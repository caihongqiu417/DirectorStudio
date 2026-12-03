"""列出随包工程名称、实体编号、动作名称与 Runtime 字符串的交集，供人工沿调用链复核。"""
from collections import defaultdict
import json
from pathlib import Path
import re
import sys


def main():
    root = Path(__file__).resolve().parents[3]
    samples = sorted((root/"Assets/StreamingAssets/Examples").glob("*.director"))
    sources = sorted((root/"Assets/Runtime").rglob("*.cs"))
    tokens = defaultdict(set)
    for file in samples:
        d = json.loads(file.read_text("utf-8-sig"))
        tokens[file.stem].add("sample")
        tokens[d["title"]].add("title")
        for kind in ("actors", "props", "shots", "handoffs", "contacts", "dialogue"):
            for item in d.get(kind) or []:
                if item.get("id"):
                    tokens[item["id"]].add(kind+".id")
                if item.get("name"):
                    tokens[item["name"]].add(kind+".name")
                if kind=="actors":
                    for cue in item.get("actions") or []:
                        if cue.get("clip"):
                            tokens[cue["clip"]].add("action.clip")

    matches, frame_lines = [], []
    for file in sources:
        lines = file.read_text("utf-8-sig").splitlines()
        for i, line in enumerate(lines, 1):
            location = str(file.relative_to(root)).replace("\\", "/")+":"+str(i)
            for value in set(re.findall(r'"([^"\\\r\n]*)"', line)):
                if value in tokens:
                    matches.append(dict(location=location,literal=value,context=sorted(tokens[value]),code=line.strip()))
            if re.search(r"(?:[Ff]rame\s*[!=<>]=?\s*\d+|\.Seek\(\s*\d+\s*\))",line):
                frame_lines.append(dict(location=location,code=line.strip()))
    report = dict(runtimeFiles=len(sources), sampleProjects=len(samples), sampleTokens=len(tokens),
                  scope="筛出完全相同的字符串和常数帧比较。命中不等于特判；动态拼接、别名与语义需读调用点。",
                  literalHits=matches, frameCandidates=frame_lines)
    output = Path(sys.argv[1]); output.parent.mkdir(parents=True,exist_ok=True)
    output.write_text(json.dumps(report,ensure_ascii=False, indent=2),encoding="utf-8")
    print("runtime",len(sources),"examples",len(samples),"tokens",len(tokens),"literal hits",len(matches),"frame candidates",len(frame_lines))
    for hit in matches:
        if not any(part in hit["location"] for part in ("Workbench","SetDesigner")):
            print(hit["location"],hit["literal"],",".join(hit["context"]))


if __name__=="__main__":
    main()
