"""Write a frame-aligned CSV with the actual measured impulse at each step."""
import argparse, csv, tempfile
from pathlib import Path
from check import BASE, load

def export(folder):
    root=BASE/"sub"
    work=Path(tempfile.mkdtemp(prefix="table-",dir=root))
    path=work/"steps.csv"
    with path.open("x",encoding="utf-8-sig",newline="") as file:
        writer=csv.writer(file)
        writer.writerow(["试拍","作品帧","子步","子步数","时间秒","演员表面来源","本步冲量牛秒","受力分区",
            "双脚小腿最近间隙毫米","最近分区","材质","相交面配对","左脚毫米","右脚毫米","左胫毫米","右胫毫米","演员面","木箱面"])
        for name,d in load(folder/"summary.json")["cases"].items():
            rows=load(folder/(name+".steps.json"))
            if len(rows)!=d["checked"]:raise ValueError("Trace length mismatch")
            for v in rows:
                increments=v.get("impulses")
                if increments is None and not v["boundary"]:raise ValueError("Run trace.mjs for actual impulse increments")
                labels={"linear":"帧间插值","frame":"作品帧","held-start":"首帧保持"}
                writer.writerow([name,v["tick"],v["step"],v["steps"],v["timeSec"],labels[v["basis"]],
                    sum(i["impulse"] for i in increments) if increments is not None else "",
                    ",".join(sorted({i["joint"] for i in increments or []})),
                    v["gapMm"],v["zone"],v["material"],v["pairs"],
                    *(v["byZoneMm"].get(k) for k in ("LeftFoot","RightFoot","LeftShin","RightShin")),*v["near"]])
    print(path)
    return path

if __name__=="__main__":
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("checked",type=Path)
    export(BASE/"sub"/p.parse_args().checked)
