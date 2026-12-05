"""按固定来源、内容摘要补齐真人动作，并把同次拍摄的 A/B 登记到同期片库。"""
import hashlib
import json
from pathlib import Path
import urllib.request
import uuid

root=Path(__file__).resolve().parents[3]
out=root/"Assets/StreamingAssets/Examples/Motions"
catalog=out/"combat.json"
data=json.loads(catalog.read_text("utf8"))
revision="09a07f54f3bbb58797325f009282d0b2048a2871"
captures=[("cmuCast","戏剧动作 · 舞台挥舞","002","02_07","40999e80d85823b2a10f0d1175065d86543d22cd115bad759d3c10ddf712c6de"),
          ("cmuDodge","躲避 · 真人动捕","076","76_03","ee3c4f559ad2fde91b40b77b076d149c2269e33da4acd6c87bfa03d596f1104a")]
captures += [
    ("cmuBoxing","拳击排练 · 真人独演","013","13_17","5eba9811c5031d661f013e7269233c21878a9b70be0a1a4bed49baaec0161634"),
    ("cmuGuard","防守准备 · 真人独演","076","76_04","d27e9f73ef5925e8bc68dedd732659db83c0fa00b0f11d613bfade1259815dad"),
    ("pullA","拉扯 · 牵引方 A","018","18_04","cd677a3640061bb0c7d921d4ff0a1a6dad3dc4932ca9cfb09f7a461d72810d9d"),
    ("pullB","拉扯 · 抵住方 B","019","19_04","f9265ea493c0b4dbe9ccee098a8ee636f32a49d37f6377eaba2cd04c399d6f94"),
    ("disputeA","争执 · 同期演员 A","018","18_10","5dd2d8c4985e0b56c352f1276a428bf10f81f698baa791840ef10528b7d093a8"),
    ("disputeB","争执 · 同期演员 B","019","19_10","12634f85d73a5790752a94f3d8112d14971dae88405fce792436696aff7dd63c"),
    ("stumbleA","失足相撞 · 演员 A","022","22_12","5a0106657cd39d31b3104239d485a8674d1ed99a52df1b3c2eeec0aeb91bc7de"),
    ("stumbleB","失足相撞 · 演员 B","023","23_12","e8fff3de8e6baa3df6db5b54e0a3aa98efd0d4b630f4ba60592c2cfb57ade688"),
]
ranges={"cmuBoxing":(215,365),"cmuGuard":(49,205),"pullA":(1,405),"pullB":(1,405),
        "disputeA":(1,1805),"disputeB":(1,1805),"stumbleA":(1,304),"stumbleB":(1,304)}
for role,name,subject,trial,digest in captures:
    file=out/(digest+".bvh")
    relative=f"{revision}/data/{subject}/{trial}.bvh"
    local=root/"Evidence/CombatLibrary"/(trial+".bvh")
    cached=file if file.exists() else local
    raw=cached.read_bytes() if cached.exists() else urllib.request.urlopen("https://raw.githubusercontent.com/una-dinosauria/cmu-mocap/"+relative,timeout=60).read()
    assert hashlib.sha256(raw).hexdigest()==digest
    if cached!=file:file.write_bytes(raw)
    meta=file.with_suffix(".bvh.meta")
    if not meta.exists():meta.write_text("fileFormatVersion: 2\nguid: "+uuid.uuid4().hex+"\n","utf8")
    credit=(f"CMU Graphics Lab Motion Capture Database, {trial}, NSF EIA-0196217. https://mocap.cs.cmu.edu/ . "
            "BVH conversion: Bruce Hahne / cgspeed. https://github.com/una-dinosauria/cmu-mocap/blob/"+relative+
            " . CMU permits inclusion in products but prohibits direct resale of its source data or conversions.")
    data["moves"]=[m for m in data["moves"] if m["role"]!=role]
    entry=dict(role=role,motion=dict(name=name,asset="bvh:"+digest,credit=credit,joints=[dict(semantic="Neck",source="Neck1")]))
    entry["firstSample"],entry["lastSample"]=ranges.get(role,(1,0))
    if role in ("cmuGuard","cmuDodge"):
        entry["defenseFromStart"]=True
    data["moves"].append(entry)
catalog.write_text(json.dumps(data,ensure_ascii=False,indent=2)+"\n","utf8")

paired=out/"paired.json"
pairs=json.loads(paired.read_text("utf8"))
for name,first,second in [("拉扯 · 牵引与抵住","pullA","pullB"),("争执 · 面对面手势","disputeA","disputeB"),
                          ("失足 · 撞向同伴","stumbleA","stumbleB")]:
    entries={entry["role"]:entry for entry in data["moves"]}
    pairs["takes"]=[t for t in pairs["takes"] if t["name"]!=name]
    pairs["takes"].append(dict(name=name,a=entries[first]["motion"],b=entries[second]["motion"],firstA=1,firstB=1,metersPerUnit=0.056444))
paired.write_text(json.dumps(pairs,ensure_ascii=False,indent=2)+"\n","utf8")
