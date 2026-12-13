"""Read a saved map and compare SceneCapture2D's native final LDR colour.
Use a level generated with the hemisphere-capable adapter. The optional
controls change the transient world only. Use manual-gamma for the
0 EV, LDR display-ready versions.
Never saves or alters a map on disk. Use an isolated Python commandlet
with -AllowCommandletRendering, a real graphics device and a fresh output."""
import json
import math
import os
from pathlib import Path
import unreal as ue


def vec(p):
    return ue.Vector(p[0] * 100, p[2] * 100, p[1] * 100)


def run():
    command = ue.SystemLibrary.get_command_line().lower()
    if '-run=pythonscript' not in command or '-allowcommandletrendering' not in command:
        raise RuntimeError('Use a graphical batch commandlet in an isolated project')
    folder = Path(os.environ['ZAOJING_RENDER_OUTPUT'])
    folder.mkdir(exist_ok=False, parents=True)
    doc = json.loads(Path(os.environ['ZAOJING_MANIFEST']).read_text(encoding='utf-8'))
    level = os.environ['ZAOJING_UE_SCENE']
    world = ue.EditorLoadingAndSavingUtils.load_map(level)
    if world is None:
        raise RuntimeError('Could not open ' + level)
    editor = ue.get_editor_subsystem(ue.EditorActorSubsystem)
    tagcount = 0
    materials = set()
    for actor in editor.get_all_level_actors():
        if any(str(t).startswith('zaojing:') for t in actor.tags):
            tagcount += 1
        if isinstance(actor, ue.DirectionalLight):
            light = actor.get_component_by_class(ue.DirectionalLightComponent)
            ue.log(f"ZAOJING_LIGHT sun={actor.get_actor_forward_vector()} intensity={light.get_editor_property('intensity')}")
        if isinstance(actor, ue.StaticMeshActor):
            comp = actor.static_mesh_component
            for idx in range(comp.get_num_materials()):
                m = comp.get_material(idx)
                if not m:
                    raise RuntimeError('Missing material on ' + actor.get_actor_label())
                materials.add(m.get_path_name())
    ue.log(f'ZAOJING_GRAPHICS map={level} tags={tagcount} unique_materials={len(materials)}')
    first = doc['cameras'][0]['view']
    location = vec(first['eye'])
    actor = editor.spawn_actor_from_class(ue.SceneCapture2D, location, (vec(first['target']) - location).rotator())
    camera = actor.get_component_by_class(ue.SceneCaptureComponent2D)
    camera.set_editor_property('capture_every_frame', False)
    camera.set_editor_property('capture_on_movement', False)
    camera.set_editor_property('capture_source', ue.SceneCaptureSource.SCS_FINAL_COLOR_LDR)
    ue.SystemLibrary.execute_console_command(world, 'Editor.AsyncAssetCompilationFinishAll')
    base = folder
    pp = camera.get_editor_property('post_process_settings').copy()
    ue.log(f"ZAOJING_EXPOSURE before={pp.auto_exposure_method} bias={pp.auto_exposure_bias} physical={pp.auto_exposure_apply_physical_camera_exposure}")
    sunlight = next(a for a in editor.get_all_level_actors() if isinstance(a,ue.DirectionalLight)).get_component_by_class(ue.DirectionalLightComponent)
    fill = next(a for a in editor.get_all_level_actors() if isinstance(a,ue.SkyLight)).get_component_by_class(ue.SkyLightComponent)
    ue.log(f"ZAOJING_SKY sky={fill.get_editor_property('source_type')} fill={fill.get_editor_property('intensity')} cube={fill.get_editor_property('cubemap')}")
    ue.SystemLibrary.execute_console_command(world, 'r.SkylightRecapture')
    for group in ['native', 'gamma', 'manual', 'manual-gamma', 'manual-srgb', 'no-atmosphere', 'no-fill']:
        folder = base / group
        folder.mkdir()
        total = 0
        if group == 'manual':
            pp.set_editor_property('override_auto_exposure_method',True)
            pp.set_editor_property('auto_exposure_method',ue.AutoExposureMethod.AEM_MANUAL)
            pp.set_editor_property('override_auto_exposure_apply_physical_camera_exposure',True)
            pp.set_editor_property('auto_exposure_apply_physical_camera_exposure',False)
            pp.set_editor_property('override_auto_exposure_bias',True)
            pp.set_editor_property('auto_exposure_bias',0.)
            camera.set_editor_property('post_process_settings',pp)
            camera.set_editor_property('post_process_blend_weight',1.)
            ue.log(f"ZAOJING_EXPOSURE tested={pp.auto_exposure_method} bias={pp.auto_exposure_bias} physical={pp.auto_exposure_apply_physical_camera_exposure}")
        if group == 'no-atmosphere':
            sunlight.set_atmosphere_sun_light(False)
        if group == 'no-fill':
            sunlight.set_atmosphere_sun_light(True)
            fill.set_visibility(False)
        for shot in doc['cameras']:
            view = shot['view']
            if view.get('ortho'):
                continue
            width = 1216
            height = round(width / view['aspect'])
            texture = ue.RenderingLibrary.create_render_target2d(world, width, height, ue.TextureRenderTargetFormat.RTF_RGBA8_SRGB if group=='manual-srgb' else ue.TextureRenderTargetFormat.RTF_RGBA8)
            if group in ('gamma','manual-gamma','no-atmosphere','no-fill'):
                texture.set_editor_property('target_gamma',2.2)
            camera.set_editor_property('texture_target', texture)
            horizontal = math.degrees(2 * math.atan(math.tan(math.radians(view['fov'])/2) * view['aspect']))
            camera.set_editor_property('fov_angle', horizontal)
            eye = vec(view['eye'])
            target = vec(view['target'])
            actor.set_actor_location_and_rotation(eye, (target-eye).rotator(), False, True)
            camera.capture_scene()
            ue.SystemLibrary.execute_console_command(world, 'Editor.AsyncAssetCompilationFinishAll')
            camera.capture_scene()
            total += 1
            path = folder / f'{total:02d}.png'
            ue.RenderingLibrary.export_render_target(world, texture, str(folder), path.name)
            if not path.exists() or path.stat().st_size < 512:
                raise RuntimeError('Capture failed ' + str(path))
            ue.log(f"ZAOJING_IMAGE path={path} name={shot['name']} size={width}x{height} fovx={horizontal} eye={eye} target={target}")
            camera.set_editor_property('texture_target', None)
            ue.RenderingLibrary.release_render_target2d(texture)
    if total < 1:
        raise RuntimeError('No perspective shots')
    ue.log(f'ZAOJING_CAPTURE_OK shots={total} folder={folder}')


run()
