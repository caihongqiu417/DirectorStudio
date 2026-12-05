"""将两条有来源记录的 CMU 表演追加到已从 KayKit 原件生成的片库。"""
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
for role,name,subject,trial,digest in captures:
    file=out/(digest+".bvh")
    relative=f"{revision}/data/{subject}/{trial}.bvh"
    local=root/"Evidence/CombatLibrary"/(trial+".bvh")
    raw=local.read_bytes() if local.exists() else urllib.request.urlopen("https://raw.githubusercontent.com/una-dinosauria/cmu-mocap/"+relative,timeout=60).read()
    assert hashlib.sha256(raw).hexdigest()==digest
    file.write_bytes(raw)
    meta=file.with_suffix(".bvh.meta")
    if not meta.exists():meta.write_text("fileFormatVersion: 2\nguid: "+uuid.uuid4().hex+"\n","utf8")
    credit=(f"CMU Graphics Lab Motion Capture Database, {trial}, NSF EIA-0196217. https://mocap.cs.cmu.edu/ . "
            "BVH conversion: Bruce Hahne / cgspeed. https://github.com/una-dinosauria/cmu-mocap/blob/"+relative+
            " . CMU permits inclusion in products but prohibits direct resale of its source data or conversions.")
    data["moves"]=[m for m in data["moves"] if m["role"]!=role]
    data["moves"].append(dict(role=role,motion=dict(name=name,asset="bvh:"+digest,credit=credit,joints=[dict(semantic="Neck",source="Neck1")])))
catalog.write_text(json.dumps(data,ensure_ascii=False,indent=2)+"\n","utf8")
