"""Use -ExecutePythonScript in a fresh UE process. The sole output map is a fresh copy.
The lighter -run=pythonscript also probes geometry but cannot confirm global editor selection.
"""
import csv
import json
import os
from pathlib import Path
import runpy
import uuid
import unreal as ue

args = ue.SystemLibrary.get_command_line().lower()
full_editor = '-executepythonscript=' in args
if not full_editor and '-run=pythonscript' not in args:
    raise RuntimeError('Use a dedicated script process in an isolated project')
path = Path(os.environ['ZAOJING_PROBES'])
profile = json.loads(path.read_text(encoding='utf-8'))
doc = json.loads(Path(os.environ['ZAOJING_MANIFEST']).read_text(encoding='utf-8'))
if profile['worldId'] != doc['id']:
    raise ValueError('World mismatch')
tools = ue.EditorLoadingAndSavingUtils
editor = ue.get_editor_subsystem(ue.EditorActorSubsystem)
level = os.environ['ZAOJING_UE_SCENE']
adapter = Path(__file__).resolve().parents[1] / 'adapters' / 'unreal' / 'import_zaojing.py'
world = runpy.run_path(str(adapter))['load_for_query'](level)
up = ue.Vector(0, 0, 1)
rise = up * (100 * profile['step'])
channel = ue.TraceTypeQuery.ECC_VISIBILITY
off = ue.DrawDebugTrace.NONE


def key(actor):
    return next((str(t)[8:] for t in actor.tags if str(t).startswith('zaojing:')), '') if actor else ''


def vec(p):
    return ue.Vector(p['x'], p['z'], p['y'])


def table():
    pairs = [(key(a), a) for a in editor.get_all_level_actors() if key(a)]
    if len(pairs) != len(dict(pairs)):
        raise ValueError('Duplicate actor tags')
    return dict(pairs)


actors = table()
nodes = {n['id']: n for n in doc['nodes'] if 'mesh' in n or 'light' in n}
markers = {'@marker:' + m['id']: m for m in doc['markers']}
if set(actors) != set(nodes) | set(markers):
    raise ValueError('Missing/extra actors')
origin = {k: a.get_actor_location() for k, a in actors.items()}
with path.with_suffix('.ue-actors.csv').open('x', newline='', encoding='utf-8') as f:
    rows = csv.writer(f)
    rows.writerow(['id', 'kind', 'folder', 'mesh', 'profile', 'body', 'selected'])
    for k, a in actors.items():
        n = nodes.get(k) or markers[k]
        tags = [str(t) for t in a.tags]
        x, y, z = n['translation']
        if (a.get_actor_location()-ue.Vector(x, z, y)*100).length() > .1:
            raise ValueError('Transform ' + k)
        if k in markers:
            if not isinstance(a, ue.TargetPoint) or any('marker:' + t not in tags for t in n['tags']):
                raise ValueError('Marker tags ' + k)
        elif 'source:' + n['sourceId'] not in tags:
            raise ValueError('Source ' + k)
        mesh_name = name = body = ''
        if 'mesh' in n:
            comp = a.static_mesh_component
            mesh = comp.static_mesh
            mesh_name = mesh.get_path_name()
            name = str(comp.get_collision_profile_name())
            body = str(mesh.get_editor_property('body_setup').get_editor_property('collision_trace_flag'))
            if name != ('NoCollision' if n['collision'] == 'none' else 'BlockAll'):
                raise ValueError('Unexpected profile ' + k + ' ' + name)
        editor.set_selected_level_actors([a])
        selected = [key(item) for item in editor.get_selected_level_actors()] == [k]
        if not selected:
            editor.set_actor_selection_state(a, True)
            selected = [key(item) for item in editor.get_selected_level_actors()] == [k]
            editor.set_actor_selection_state(a, False)
        rows.writerow([k, n.get('kind', 'marker'), a.get_folder_path(), mesh_name, name, body, int(selected)])
editor.set_selected_level_actors([])


def ray(a, b, complex_query=False, ignore=None):
    h = ue.SystemLibrary.line_trace_single(world, a, b, channel, complex_query, ignore or [], off)
    return h.to_tuple() if h is not None else None


def distance(h, start):
    return (h[4]-start).length()/100 if h else ''


first = vec(profile['points'][0])*100
for mode in [False, True]:
    h = ray(first+rise, first-rise, mode)
    ue.log(f'ZAOJING_START world={world} mode={mode} start={first} hit={key(h[9]) if h else None}')


# Isolate each mesh in a real line trace. This provides a separate measure
# from the editor selection set, which can be empty in a headless commandlet.
with path.with_suffix('.ue-pick.csv').open('x', newline='', encoding='utf-8') as f:
    rows = csv.writer(f)
    rows.writerow(['id', 'collision', 'hit', 'rays'])
    for k, n in nodes.items():
        if 'mesh' not in n:
            continue
        actor = actors[k]
        centre, half = actor.get_actor_bounds(False)
        others = [other for id_, other in actors.items() if id_ != k]
        found = ''
        tries = 0
        for direction in [up, ue.Vector(1, 0, 0), ue.Vector(0, 1, 0)]:
            reach = direction*(half.length()+1)
            for fraction in [0, -.75, .75, -.5, .5]:
                at = centre+up*(half.z*fraction)
                h = ray(at+reach, at-reach, True, others)
                tries += 1
                if h:
                    found = key(h[9])
                    break
            if found:
                break
        rows.writerow([k, n['collision'], found, tries])


with path.with_suffix('.ue-terrain.csv').open('x', newline='', encoding='utf-8') as f:
    rows = csv.writer(f)
    rows.writerow(['x', 'z', 'sdk_y', 'simple_y', 'complex_y'])
    others = [a for k, a in actors.items() if k != '@terrain']
    for p in profile['grid']:
        at = vec(p)*100
        hits = [ray(at+up*10000, at-up*10000, mode, others) for mode in [False, True]]
        rows.writerow([p['x'], p['z'], p['y']] + [h[4].z/100 if h and key(h[9]) == '@terrain' else '' for h in hits])


with path.with_suffix('.ue-sweep.csv').open('x', newline='', encoding='utf-8') as f:
    rows = csv.writer(f)
    rows.writerow(['mode', 'test', 'sample', 'support', 'floor', 'right', 'left', 'head', 'lift', 'hit', 'penetrating'])
    for mode in [False, True]:
        for test in profile['tests']:
            radius, height = test['radius']*100, test['height']*100
            last = None
            count = 0
            for i, p in enumerate(profile['points']):
                at = vec(p)*100
                h = ray(at+rise, at-rise, mode)
                if not h:
                    raise ValueError(f'No support {i}')
                sole = h[4]
                right = vec(p['right'])
                middle = sole + up * (50*profile['height'])
                extent = 100*doc['terrain']['span']
                # UE Python's unary minus can negate the original Vector in
                # place. Compute each side with an independent signed scale.
                gaps = [distance(ray(middle, middle+right*sign, mode), middle) for sign in [extent, -extent]]
                gaps.append(distance(ray(middle, middle+up*extent, mode), middle))
                if gaps[2] != '':
                    gaps[2] += profile['height']/2
                # Step up to the highest actual support at heel/toe or sides,
                # limited by the declared step. Add 1 cm contact skin.
                high = sole.z
                for d in [ue.Vector(1, 0, 0), ue.Vector(0, 1, 0)]:
                    for side in [-radius, radius]:
                        edge = sole+d*side
                        eh = ray(edge+rise, edge, mode)
                        if eh:
                            high = max(high, eh[4].z)
                centre = ue.Vector(sole.x, sole.y, high + height/2 + 1)
                # Sweep every interval and report initial penetration too.
                collision = ue.SystemLibrary.capsule_trace_single(world, last if last is not None else centre,
                    centre, radius, height/2, channel, mode, [], off)
                last = centre
                hit = collision.to_tuple() if collision is not None else None
                count += int(hit is not None)
                rows.writerow(['complex' if mode else 'simple', test['name'], i, key(h[9]), sole.z/100, *gaps,
                               (high-sole.z)/100, key(hit[9]) if hit else '', int(hit[1]) if hit else 0])
            ue.log(f"ZAOJING_SWEEP mode={mode} test={test['name']} blocked={count}")

# Select one independently editable instance of a shared mesh, relocate it
# and save as a new level. Reload and verify that no sibling changed.
target = next(k for k, n in nodes.items() if 'sample' in n and
              sum(other.get('mesh') == n['mesh'] for other in nodes.values()) > 1)
editor.set_selected_level_actors([actors[target]])
delta = ue.Vector(25, 0, 0)
if not actors[target].set_actor_location(origin[target]+delta, False, True):
    raise ValueError('Could not move ' + target)
saved = '/Game/Zaojing/Probe_' + uuid.uuid4().hex[:12] + '/Edited'
if not tools.save_map(world, saved):
    raise IOError('Save copy failed')
world = tools.load_map(saved)
after = table()
for k, old in origin.items():
    if (after[k].get_actor_location()-(old+delta if k == target else old)).length() > .1:
        raise ValueError('Moved sibling ' + k)
ue.log(f'ZAOJING_EDIT_OK moved={target} unchanged={len(after)-1} saved={saved}')

# Commandlets can produce invalid typed element handles. Measure the global
# editor selection again after save/reload when a full editor is present.
if full_editor:
    with path.with_suffix('.ue-selection.csv').open('x', newline='', encoding='utf-8') as f:
        rows = csv.writer(f)
        rows.writerow(['id', 'selected'])
        count = 0
        for k, actor in after.items():
            editor.set_selected_level_actors([actor])
            selected = [key(item) for item in editor.get_selected_level_actors()] == [k]
            count += int(selected)
            rows.writerow([k, int(selected)])
        editor.set_selected_level_actors([])
        ue.log(f'ZAOJING_SELECTION native={count} items={len(after)}')
