"""在启动 UE 前逐镜核对蓝图映射清单。只检查 ID，资产引用仍需在关卡里绑定。"""
import argparse
import json
from pathlib import Path


def read(path):
    return json.loads(path.read_text(encoding="utf-8-sig"))


def check(take, bindings):
    actors = bindings["Characters"]
    montages = bindings["SkillMontages"]
    cast = {p["id"] for p in take["cast"]}
    skills = set(take.get("skills", []))
    missing = set()

    def lookup(table, declared, key, kind):
        if key not in declared:
            missing.add(f"作品未声明 {kind} {key}")
        if not table.get(key):
            missing.add(f"映射缺少 {kind} {key}")
            return "?"
        return table[key]

    print(f'{len(take["cues"])} 镜，{take["frames"]} 帧，{take["fps"]} fps')
    for i, cue in enumerate(take["cues"], 1):
        actor = lookup(actors, cast, cue["actor"], "角色")
        target = lookup(actors, cast, cue["target"], "角色")
        action = cue["action"]
        if action == "skill":
            action = lookup(montages, skills, cue["skill"], "技能")
        start = cue["frame"]
        print(f'{i:2} [{start:4}, {start + cue["frames"]:4})  {actor} -> {target}  {action}')
    if missing:
        raise SystemExit("\n".join(sorted(missing)))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("take", type=Path)
    parser.add_argument("--bindings", type=Path, default=Path(__file__).with_name("eclipse.bindings.json"))
    args = parser.parse_args()
    check(read(args.take), read(args.bindings))
