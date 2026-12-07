"""生成一份两名演员的对战测试工程。用法：python make_test.py <输出目录> <拍子JSON或内置名>"""
import sys, json, shutil, copy
from pathlib import Path
ROOT = Path(__file__).resolve().parents[2]
SRC = ROOT / "Evidence/PairedBoxing"
def v(x, y, z): return dict(x=x, y=y, z=z)
def build(out, beats, duration=None, distance=2.6, shots=None, title="对战测试", stage=None, arena=False):
    out = Path(out); (out / "Models").mkdir(parents=True, exist_ok=True)
    base = json.loads((SRC / "进退对练.director").read_text("utf-8-sig"))
    for f in (SRC / "Models").glob("*.glb"):
        if not (out / "Models" / f.name).exists(): shutil.copyfile(f, out / "Models" / f.name)
    doc = copy.deepcopy(base); doc["title"] = title; doc["importedMotions"] = []; doc["combatCues"] = []
    for a, x, yaw in zip(doc["actors"], (-distance / 2, distance / 2), (90, -90)):
        a["position"] = v(x, 0, 0); a["yaw"] = yaw; a["path"] = []; a["actions"] = []
    import os
    # 选角与装备：CAST="Sakurada:fist_blade+pauldron,Shino:sword+halo"
    for a, spec in zip(doc["actors"], [x for x in os.environ.get("CAST", "").split(",") if x]):
        name, _, gear = spec.partition(":"); a["asset"] = name; a["name"] = name; a["gear"] = [g for g in gear.split("+") if g]
    ids = [a["id"] for a in doc["actors"]]
    doc["fight"] = [dict(id="b%d" % i, attacker=ids[b.get("by", 0)], defender=ids[1 - b.get("by", 0)], frame=b["frame"], move=b["move"], ranged=b.get("ranged", False) or bool(b.get("form")), form=b.get("form", ""),
                         outcome=b.get("outcome", "auto"), power=b.get("power", 1), chase=b.get("chase", True), skill=b.get("skill", ""), camera=b.get("camera", "")) for i, b in enumerate(beats)]
    doc["duration"] = duration or max(b["frame"] for b in beats) + 60
    doc["canvasWidth"] = 1280; doc["canvasHeight"] = 720
    key = dict(frame=0, position=v(.6, 1.3, -6.6), aim=v(.6, .95, 0), focal=32, focus=6.6, aperture=8, roll=0, ease=True, bezierMove=False, outHandle=v(0, 0, 0), inHandle=v(0, 0, 0), targetOffset=v(0, 0, 0))
    shot = doc["shots"][0]; shot["keys"] = [key]; shot["start"] = 0; shot["target"] = ""; doc["shots"] = shots or [shot]
    if stage: doc["stage"].update(stage)
    if arena:
        doc["stage"].update(dict(set="Arena", weather="Rain", hour=21.5, intensity=.55, rain=.55, wind=.35))
        doc["look"].update(dict(bloom=.4, vignette=.4, filmic=True, exposureEV=.75, atmosphere=0, nodes=[]))
        def lamp(name, pos, color, power, rng): return dict(id=name, name=name, position=v(*pos), color=dict(r=color[0], g=color[1], b=color[2], a=1), intensity=power, radius=.3, range=rng,
                                                              previewPowerScale=0, enabled=True, start=0, end=0, rectangular=False, width=.7, height=.24, rotation=v(0, 0, 0), shot="")
        doc["lamps"] = [lamp("主光", (-3.5, 3.6, -4.5), (1, .82, .64), 2.0, 14), lamp("轮廓光", (4.5, 3.4, 5.5), (.45, .62, 1), 2.6, 14), lamp("补光", (2, 1.4, -5), (.5, .6, .8), .5, 12)]
        shot["auto"] = "fight"; shot["keys"] = []; doc["shutterAngle"] = 180
    (out / "test.director").write_text(json.dumps(doc, ensure_ascii=False, indent=1), "utf-8")
    return out / "test.director"
PRESETS = {
    "show": [dict(frame=16, move="punch_l"), dict(frame=52, move="kick_r", by=1, camera="close"), dict(frame=96, move="sword_c", skill="fire", camera="low"),
             dict(frame=170, move="punch_lunge_r", by=1, ranged=True, skill="thunder", power=1.2, camera="shoulder"), dict(frame=236, move="kick_round_r", power=1.0, camera="orbit"),
             dict(frame=290, move="kick_spin", by=1, power=1.2, skill="frost", camera="low")],
    "skills": [dict(frame=12, move="sword_a", form="wave", skill="gold"), dict(frame=80, move="punch_lunge_r", by=1, form="strike", skill="thunder", camera="low"),
               dict(frame=150, move="kick_front_r", form="spikes", skill="frost"), dict(frame=225, move="punch_lunge_r", by=1, form="pillar", skill="gold", power=1.5, camera="orbit"),
               dict(frame=320, move="sword_a", form="tornado", skill="wind"), dict(frame=400, move="sword_c", skill="fire", camera="close")],
    "basic": [dict(frame=18, move="punch_l"), dict(frame=62, move="kick_r", by=1), dict(frame=104, move="kick_round_r", power=1.0), dict(frame=160, move="kick_spin", by=1, power=1.2)],
}
if __name__ == "__main__":
    beats = PRESETS.get(sys.argv[2]) if len(sys.argv) > 2 and sys.argv[2] in PRESETS else json.loads(sys.argv[2]) if len(sys.argv) > 2 else PRESETS["basic"]
    print(build(sys.argv[1], beats, arena=len(sys.argv) > 3))
