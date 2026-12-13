"""UE 5 Interchange editor import. Run in a NEW commandlet process only."""
import hashlib
import csv
import json
import math
import os
from pathlib import Path
import re
import uuid

import unreal as ue


def vec(values, factor=1.0):
    # Matches GLTFCore's ConvertVec3, including change of handedness.
    x, y, z = values
    return ue.Vector(x * factor, z * factor, y * factor)


def rot(values):
    x, y, z, w = values
    return ue.Quat(-x, -z, -y, w)


def load_for_query(level):
    """Load a previously imported level in a dedicated editor scripting process.

    The commandlet does not run the normal editor tick. Keep the static meshes
    resident and force LOD 0 availability before registering level components.
    Never replace a user's open editor world.
    """
    args = ue.SystemLibrary.get_command_line().lower()
    if '-run=pythonscript' not in args and '-executepythonscript=' not in args:
        raise RuntimeError('Use a separate script process for physics queries')
    tools = ue.EditorLoadingAndSavingUtils
    tools.new_blank_map(False)
    assets = ue.EditorAssetLibrary
    preloaded = []
    for name in assets.list_assets(level.rsplit('/', 1)[0], True):
        if '/StaticMeshes/' not in name:
            continue
        mesh = assets.load_asset(name)
        if isinstance(mesh, ue.StaticMesh):
            preloaded.append(mesh)
            mesh.get_num_triangles(0)
    ue.log(f'ZAOJING_LOADED meshes={len(preloaded)}')
    return tools.load_map(level)


def rgb(hex_color):
    c = bytes.fromhex(hex_color.lstrip('#'))
    return ue.LinearColor(*(v / 255 / 12.92 if v <= 10 else ((v / 255 + .055) / 1.055) ** 2.4 for v in c), 1)


def vertex_surface(data):
    # Scope this conversion to an untextured, opaque, single-surface GLB.
    # In mixed meshes Interchange can reorder/coalesce material slots.
    size = int.from_bytes(data[12:16], 'little')
    doc = json.loads(data[20:20+size])
    primitives = [p for mesh in doc['meshes'] for p in mesh['primitives']]
    if len(doc.get('materials', [])) != 1 or not all(
            'COLOR_0' in p['attributes'] and p.get('material') == 0 for p in primitives):
        return None
    material = doc['materials'][0]
    if material.get('alphaMode', 'OPAQUE') != 'OPAQUE' or material.get('extensions'):
        return None
    pbr = material.get('pbrMetallicRoughness', {})
    if any(key.endswith('Texture') for obj in [pbr, material] for key in obj):
        return None
    return material


def apply_vertex_surface(mesh, source, dest):
    # Interchange retains COLOR_0 on the mesh but its default material need
    # not read that channel. Construct a reusable native graph for this GLB.
    if len(mesh.get_editor_property('static_materials')) != 1:
        raise ValueError('Vertex-colour surface must have exactly one slot')
    assets = ue.AssetToolsHelpers.get_asset_tools()
    mat = assets.create_asset('M_VertexColour', dest, ue.Material, ue.MaterialFactoryNew())
    if not mat:
        raise RuntimeError('Could not create vertex-colour material')
    mat.set_editor_property('two_sided', source.get('doubleSided', False))
    edit = ue.MaterialEditingLibrary
    pbr = source.get('pbrMetallicRoughness', {})

    def expression(cls, x, y):
        return edit.create_material_expression(mat, cls, x, y)

    def vector(v, x, y):
        node = expression(ue.MaterialExpressionConstant3Vector, x, y)
        node.set_editor_property('constant', ue.LinearColor(*v[:3], 1))
        return node

    def connect(node, prop):
        if not edit.connect_material_property(node, '', prop):
            raise RuntimeError('Could not connect ' + str(prop))

    vertex = expression(ue.MaterialExpressionVertexColor, -700, 0)
    base = vector(pbr.get('baseColorFactor', [1, 1, 1, 1]), -700, 200)
    product = expression(ue.MaterialExpressionMultiply, -360, 0)
    if not (edit.connect_material_expressions(vertex, '', product, 'A') and
            edit.connect_material_expressions(base, '', product, 'B')):
        raise RuntimeError('Could not connect vertex colour')
    connect(product, ue.MaterialProperty.MP_BASE_COLOR)
    for i, (key, prop) in enumerate([
            ('roughnessFactor', ue.MaterialProperty.MP_ROUGHNESS),
            ('metallicFactor', ue.MaterialProperty.MP_METALLIC)]):
        constant = expression(ue.MaterialExpressionConstant, -360, 180+i*110)
        constant.set_editor_property('r', pbr.get(key, 1.0))
        connect(constant, prop)
    if 'emissiveFactor' in source:
        connect(vector(source['emissiveFactor'], -360, 420), ue.MaterialProperty.MP_EMISSIVE_COLOR)
    edit.recompile_material(mat)
    mesh.set_material(0, mat)
    if not ue.EditorAssetLibrary.save_loaded_asset(mat, False):
        raise IOError('Could not save vertex-colour material')
    ue.log(f'ZAOJING_VERTEX_COLOUR mesh={mesh.get_path_name()} material={mat.get_path_name()}')


def load_mesh(root, entry, dest, preserve_fallback):
    key = entry['hash']
    if not re.fullmatch('[0-9a-f]{64}', key):
        raise ValueError('Invalid SHA256')
    path = root / 'Models' / (key + '.glb')
    data = path.read_bytes()
    if hashlib.sha256(data).hexdigest() != key:
        raise ValueError('Model hash mismatch: ' + key)
    surface = vertex_surface(data)
    del data
    task = ue.AssetImportTask()
    task.set_editor_property('filename', str(path))
    task.set_editor_property('destination_path', dest + '/M_' + key[:16])
    task.set_editor_property('automated', True)
    task.set_editor_property('replace_existing', False)
    task.set_editor_property('save', True)
    ue.AssetToolsHelpers.get_asset_tools().import_asset_tasks([task])
    meshes = [m for m in task.get_objects() if isinstance(m, ue.StaticMesh)]
    if len(meshes) != 1:
        raise ValueError(f'{key}: expected one mesh, found {len(meshes)}')
    mesh = meshes[0]
    # Interchange enables Nanite by default in 5.8. Chaos traces the
    # fallback geometry. Letting the automatic policy decimate terrain
    # changes where actors stand, even when visual bounds still match.
    # Thin ground cover is also destroyed by whole-tile simplification on
    # non-Nanite render paths. Preserve its mesh without adding collision.
    if preserve_fallback or surface is not None:
        settings = mesh.get_editor_property('nanite_settings').copy()
        if settings.enabled:
            before = mesh.get_num_triangles(0)
            settings.fallback_target = ue.NaniteFallbackTarget.PERCENT_TRIANGLES
            settings.fallback_percent_triangles = 1.0
            settings.fallback_relative_error = 0.0
            mesh.set_editor_property('nanite_settings', settings)
            ue.log(f'ZAOJING_FALLBACK {key} before={before} after={mesh.get_num_triangles(0)}')
    box = mesh.get_bounding_box()
    delta = max((box.min - vec(entry['min'], 100)).length(), (box.max - vec(entry['max'], 100)).length())
    # Interchange can weld vertices, but may not re-centre or rescale a pivot.
    if delta > .1:
        raise ValueError(f'{key}: local mesh bounds drift {delta} cm')
    if surface is not None:
        apply_vertex_surface(mesh, surface, dest + '/M_' + key[:16])
    materials = mesh.get_editor_property('static_materials')
    if not materials or any(not m.get_editor_property('material_interface') for m in materials):
        raise ValueError('Missing materials: ' + key)
    ue.log(f'ZAOJING_MESH {key} materials={len(materials)} bounds_delta_cm={delta:.6g}')
    body = mesh.get_editor_property('body_setup')
    if body:
        body.set_editor_property('collision_trace_flag', ue.CollisionTraceFlag.CTF_USE_COMPLEX_AS_SIMPLE)
    if not ue.EditorAssetLibrary.save_loaded_asset(mesh, False):
        raise IOError('Mesh save failed: ' + key)
    return mesh


def irradiance(doc):
    if 'hemisphere' in doc:
        return doc['hemisphere']['sky'], doc['hemisphere']['ground']
    # Compatibility for early exchange@1 packages before explicit irradiance.
    sky = doc['sky']
    c = sky['cloud']
    x = min(1., max(0., (math.sin(math.pi * (sky['hour'] - 6) / 12) + .2) / .42))
    gain = .13 + x*x*(3-2*x)*(.7+c*.45)
    def channels(value):
        return [v/255/12.92 if v <= 10 else ((v/255+.055)/1.055)**2.4 for v in bytes.fromhex(value)]
    return ([gain*(a+(b-a)*c) for a,b in zip(channels('8dbaff'),channels('e2efff'))],
            [gain*b for b in channels('aa9683')])


def environment(doc, world, editor, dest, sun):
    # Integrating constant + first-order radiance with a clamped cosine
    # multiplies its coefficients by pi and 2*pi/3 respectively.
    top, bottom = irradiance(doc)
    if max(top+bottom) <= 0:
        return
    data = bytearray(b'#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n-Y 32 +X 64\n')
    for row in range(32):
        up = math.cos(math.pi*(row+.5)/32)
        colour = [max(0., (2*(t+b)+3*(t-b)*up)/(4*math.pi)) for t,b in zip(top,bottom)]
        exponent = math.frexp(max(colour))[1]
        rgbe = [int(v*2**(8-exponent)) for v in colour] + [128+exponent]
        data.extend((2,2,0,64))
        for channel in rgbe:
            data.extend((192,channel))
    file = Path(ue.Paths.convert_relative_path_to_full(ue.Paths.project_saved_dir())) / 'Zaojing' / dest.split('/')[-1] / 'Hemisphere.hdr'
    file.parent.mkdir(parents=True, exist_ok=True)
    file.write_bytes(data)
    task = ue.AssetImportTask()
    task.set_editor_property('filename', str(file))
    task.set_editor_property('destination_path', dest + '/Environment')
    task.set_editor_property('automated', True)
    task.set_editor_property('save', True)
    ue.AssetToolsHelpers.get_asset_tools().import_asset_tasks([task])
    cube = next(m for m in task.get_objects() if isinstance(m, ue.TextureCube))
    sun.set_atmosphere_sun_light(True)
    editor.spawn_actor_from_class(ue.SkyAtmosphere, ue.Vector())
    actor = editor.spawn_actor_from_class(ue.SkyLight, ue.Vector())
    light = actor.get_component_by_class(ue.SkyLightComponent)
    light.set_mobility(ue.ComponentMobility.MOVABLE)
    light.set_editor_property('source_type', ue.SkyLightSourceType.SLS_SPECIFIED_CUBEMAP)
    light.set_editor_property('lower_hemisphere_is_black', False)
    light.set_cubemap(cube)
    light.recapture_sky()
    ue.log(f'ZAOJING_IRRADIANCE sky={top} ground={bottom} cube={cube.get_path_name()}')


def run(path):
    doc = json.loads(path.read_text(encoding='utf-8'))
    if doc['format'] != 'zaojing/exchange@1' or doc['coordinates'] != 'RH_Y_UP_METRES_XYZW':
        raise ValueError('Unsupported format')
    dest = '/Game/Zaojing/Import_' + uuid.uuid4().hex[:12]
    level = dest + '/Layout'
    preserve = {n['mesh'] for n in doc['nodes'] if n['collision'] != 'none' or n['kind'] == 'cover'}
    meshes = {m['hash']: load_mesh(path.parent, m, dest, m['hash'] in preserve) for m in doc['meshes']}
    tools = ue.EditorLoadingAndSavingUtils
    world = tools.new_blank_map(False)
    editor = ue.get_editor_subsystem(ue.EditorActorSubsystem)
    expected = {}
    for n in doc['nodes']:
        p = vec(n['translation'], 100)
        q = rot(n['rotation'])
        if 'mesh' in n:
            actor = editor.spawn_actor_from_class(ue.StaticMeshActor, p, q.rotator())
            comp = actor.static_mesh_component
            comp.set_static_mesh(meshes[n['mesh']])
            comp.set_collision_profile_name('NoCollision' if n['collision'] == 'none' else 'BlockAll')
        elif 'light' in n:
            light = n['light']
            spot = light['type'] == 'spot'
            if spot:
                q = q * ue.Rotator(roll=0, pitch=-90, yaw=0).quaternion()
            actor = editor.spawn_actor_from_class(ue.SpotLight if spot else ue.PointLight, p, q.rotator())
            comp = actor.get_component_by_class(ue.PointLightComponent)
            comp.set_light_color(rgb(light['color']))
            comp.set_editor_property('intensity_units', ue.LightUnits.CANDELAS)
            comp.set_intensity(light['power'])
            comp.set_attenuation_radius(light['distance'] * 100)
            if spot:
                comp.set_outer_cone_angle(light['cone'] / 2)
        else:
            # Paint areas have already contributed to terrain albedo.
            continue
        actor.set_actor_scale3d(vec(n['scale']))
        actor.set_actor_label(n['name'])
        actor.set_editor_property('tags', ['zaojing:' + n['id'], 'source:' + n['sourceId']])
        if n['group']:
            actor.set_folder_path(n['group'])
        expected[n['id']] = (p, q, vec(n['scale']))
    for m in doc.get('markers', []):
        p = vec(m['translation'], 100)
        actor = editor.spawn_actor_from_class(ue.TargetPoint, p, ue.Rotator())
        key = '@marker:' + m['id']
        actor.set_actor_label(m['id'])
        actor.set_editor_property('tags', ['zaojing:' + key] + ['marker:' + t for t in m['tags']])
        expected[key] = (p, ue.Quat(0, 0, 0, 1), ue.Vector(1, 1, 1))
    sun = doc['sun']
    direction = vec(sun['toward'], -1)
    actor = editor.spawn_actor_from_class(ue.DirectionalLight, ue.Vector(), direction.rotator())
    comp = actor.get_component_by_class(ue.DirectionalLightComponent)
    comp.set_light_color(ue.LinearColor(*sun['color'], 1))
    comp.set_intensity(sun['intensity'])
    environment(doc, world, editor, dest, comp)
    if not tools.save_map(world, level):
        raise IOError('Map save failed')
    loaded = tools.load_map(level)
    found = set()
    for actor in editor.get_all_level_actors():
        tags = [str(t)[8:] for t in actor.tags if str(t).startswith('zaojing:')]
        if not tags:
            continue
        key = tags[0]
        p, q, scale = expected[key]
        if (actor.get_actor_location() - p).length() > .1 or (actor.get_actor_scale3d() - scale).length() > .001:
            raise ValueError('Placement changed: ' + key)
        actual = actor.get_actor_rotation().quaternion()
        dot = sum(getattr(q, k)*getattr(actual, k) for k in 'xyzw')
        if abs(dot) < math.cos(math.radians(.1)/2):
            raise ValueError('Orientation changed: ' + key)
        found.add(key)
    if found != set(expected):
        raise ValueError('Missing actors after reload')
    if os.getenv('ZAOJING_PROFILE'):
        source = Path(os.environ['ZAOJING_PROFILE'])
        profile = json.loads(source.read_text(encoding='utf-8'))
        if profile['worldId'] != doc['id']:
            raise ValueError('Route/world mismatch')
        missed = 0
        worst = 0
        with source.with_suffix('.ue.csv').open('w', encoding='utf-8', newline='') as f:
            rows = csv.writer(f)
            rows.writerow(['sample', 'x_m', 'z_m', 'design_y_m', 'result_y_m', 'actor'])
            for i, p in enumerate(profile['points']):
                point = vec([p['x'], p['y'], p['z']], 100)
                rise = ue.Vector(0, 0, profile['step'] * 100)
                hit = ue.SystemLibrary.line_trace_single(loaded, point + rise, point - rise,
                    ue.TraceTypeQuery.ECC_VISIBILITY, True, [], ue.DrawDebugTrace.NONE)
                if hit is None:
                    rows.writerow([i, p['x'], p['z'], p['y'], 'NaN', ''])
                    missed += 1
                    continue
                fields = hit.to_tuple()
                y = fields[4].z / 100
                actor = fields[9]
                rows.writerow([i, p['x'], p['z'], p['y'], y, actor.get_actor_label() if actor else ''])
                worst = max(worst, abs(y - p['y']))
        ue.log(f"ZAOJING_PROFILE samples={len(profile['points'])} failed={missed} maxFloorDeltaMetres={worst}")
        if missed:
            raise ValueError(f'Missed {missed} samples')
    elif os.getenv('ZAOJING_WALK'):
        a, b = [expected['@marker:' + i][0] for i in os.environ['ZAOJING_WALK'].split(',')]
        count = max(1, math.ceil((b - a).length() / 25))
        for i in range(count + 1):
            point = a + (b - a) * (i / count)
            rise = ue.Vector(0, 0, 48)
            hit = ue.SystemLibrary.line_trace_single(loaded, point + rise, point - rise,
                ue.TraceTypeQuery.ECC_VISIBILITY, True, [], ue.DrawDebugTrace.NONE)
            if hit is None:
                raise ValueError(f'Missing support at {point}')
        ue.log(f'ZAOJING_WALK samples={count + 1} length_cm={(b - a).length()}')
    ue.log(f'ZAOJING_UNREAL_OK actors={len(found)} meshes={len(meshes)} saved={level}')


if __name__ == '__main__':
    if '-run=pythonscript' not in ue.SystemLibrary.get_command_line().lower():
        raise RuntimeError('Use -run=pythonscript in a separate process to protect your open level.')
    run(Path(os.environ['ZAOJING_MANIFEST']).resolve())
