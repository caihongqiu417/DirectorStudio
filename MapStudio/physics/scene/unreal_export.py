"""Call export_placement(path) from the UE Python editor with a loaded Zaojing map."""
import json
from pathlib import Path


def collect(actors):
    records = []
    for actor in actors:
        tags = [str(tag) for tag in actor.tags]
        key = next((t[8:] for t in tags if t.startswith("zaojing:")), None)
        if not key:
            continue
        record = {"id": key, "component": actor.get_path_name()}
        if not key.startswith("@marker:"):
            component = getattr(actor, "static_mesh_component", None)
            if not component:
                continue
            record.update(sourceId=next(t[7:] for t in tags if t.startswith("source:")),
                          asset=component.get_editor_property("static_mesh").get_path_name(),
                          profile=str(component.get_collision_profile_name()))
        p, q, s = actor.get_actor_location(), actor.get_actor_rotation().quaternion(), actor.get_actor_scale3d()
        record.update(position=[p.x, p.y, p.z], rotation=[q.x, q.y, q.z, q.w], scale=[s.x, s.y, s.z])
        records.append(record)
    if not records:
        raise ValueError("Missing Zaojing tags")
    return {"format": "cine/host@1", "host": "unreal", "records": sorted(records, key=lambda r: r["id"])}


def export_placement(path):
    import unreal as ue
    data = collect(ue.get_editor_subsystem(ue.EditorActorSubsystem).get_all_level_actors())
    with Path(path).open("x", encoding="utf-8") as out:
        json.dump(data, out, ensure_ascii=False, allow_nan=False)
