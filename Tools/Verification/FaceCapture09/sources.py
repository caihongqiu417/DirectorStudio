"""取作者公开的 Live Link Face 动作，按字节保留原始表头与行，独立计算时间及左右幅度。"""
import argparse
import csv
import hashlib
import io
import json
from pathlib import Path
from zipfile import ZipFile

import numpy as np
import requests

COMMIT="6492a4a14721ed2c080ae739f453dc667d580f16"
GITHUB="https://raw.githubusercontent.com/alexdjulin/LiveLinkFace-CSV-Retarget-For-Motionbuilder/"+COMMIT
OSF="https://files.de-1.osf.io/v1/resources/6rne3/providers/osfstorage/6660caa5d835c42a624ce825"
PRIMARY_FIRST,PRIMARY_LAST=2608,2895
CHANNELS=("EyeBlinkLeft","EyeBlinkRight","JawOpen","MouthSmileLeft","MouthSmileRight","BrowInnerUp")


def sha(data):
    return hashlib.sha256(data).hexdigest()


def fetch(url,file,digest=None):
    if not file.exists():
        response=requests.get(url,timeout=(10,55))
        response.raise_for_status()
        file.write_bytes(response.content)
    content=file.read_bytes()
    if digest and sha(content)!=digest:
        raise ValueError("原件散列不匹配 "+str(file))
    return content


def parse(file):
    rows=list(csv.DictReader(io.StringIO(file.read_text("utf-8-sig"))))
    def timecode(code):
        hh,mm,ss,frame=code.split(":")
        return 3600*int(hh)+60*int(mm)+int(ss)+float(frame)/60
    times=np.array([timecode(row["Timecode"]) for row in rows])
    times-=times[0]
    assert np.all(np.diff(times)>0)
    samples={key:np.array([float(row[key]) for row in rows]) for key in CHANNELS}
    return rows,times,samples


def analyze(file):
    rows,t,signals=parse(file)
    time_delta=np.diff(t)
    def perturbation(left,right):
        diff=signals[left]-signals[right]
        i,j=int(np.argmax(diff)),int(np.argmin(diff))
        return dict(leftDominantRow=i,leftMinusRight=float(diff[i]),rightDominantRow=j,rightMinusLeft=float(-diff[j]))
    return dict(file=file.name,sha256=sha(file.read_bytes()),bytes=file.stat().st_size,
       columns=len(rows[0]),rawCountHeader=list(rows[0])[1],rows=len(rows),timecodeBasis=60,
       firstTimecode=rows[0]["Timecode"],lastTimecode=rows[-1]["Timecode"],durationSeconds=float(t[-1]),
       medianSampleIntervalSeconds=float(np.median(time_delta)),largestSampleIntervalSeconds=float(time_delta.max()),
       medianHz=float(1/np.median(time_delta)),ranges={k:[float(s.min()),float(s.max())] for k,s in signals.items()},
       blinkDifference=perturbation("EyeBlinkLeft","EyeBlinkRight"),smileDifference=perturbation("MouthSmileLeft","MouthSmileRight"))


def prepare(out):
    alex=out/"Sources/AlexDjulin";asl=out/"Sources/3D-LEX";exercise=out/"练习来源"
    for p in [alex,asl,exercise]:
        p.mkdir(parents=True,exist_ok=True)
    fetch(GITHUB+"/LICENSE",alex/"LICENSE")
    fetch(GITHUB+"/README.md",alex/"README.md")
    for n,checksum in [(3,"424bf902b436ee7bcb6dc5ef722e13348cd995e7f6d2e510abdebedfcf1b74f6"),(4,"985a5699f1384e41155480b32353d53a8851c9dc7598acf3c26187a8dadfb317")]:
        fetch(GITHUB+f"/anim/alex_rom_{n}.csv",alex/f"alex_rom_{n}.csv",checksum)
    archive=fetch(OSF,asl/"ASL_LLF.zip","4b4b3905b3c9630ac182594fd647fadce4e4527b4cf056f7b873a86ab5d2a41f")
    with ZipFile(io.BytesIO(archive)) as native:
        raw=native.read("LLF_ASL/angry.csv")
    assert sha(raw)=="9cb57e21a5c8bf69a2ea9d85f76d489c4e6d18fcd97007c9b57bf06f58ab9255"
    (asl/"angry.csv").write_bytes(raw)
    # 原文件第 0 行是表头。拷贝完整原行，保留亚帧、大小写、所有 61 列与原换行符。
    lines=(alex/"alex_rom_4.csv").read_bytes().splitlines(keepends=True)
    chunk=lines[0]+b"".join(lines[1+PRIMARY_FIRST:2+PRIMARY_LAST])
    clip=exercise/"alex_rom_4-eyes-and-mouth.csv";clip.write_bytes(chunk)
    (exercise/"LICENSE-Alexandre-Donciu-Julin.txt").write_bytes((alex/"LICENSE").read_bytes())
    report=dict(alex3=analyze(alex/"alex_rom_3.csv"),alex4=analyze(alex/"alex_rom_4.csv"),
                signer=analyze(asl/"angry.csv"),exercise=analyze(clip),firstSourceRow=PRIMARY_FIRST,lastSourceRow=PRIMARY_LAST)
    assert report["alex4"]["blinkDifference"]["rightMinusLeft"]>.9
    assert report["alex3"]["medianHz"]<31 and report["signer"]["medianHz"]>59
    (out/"源时钟与左右通道.json").write_text(json.dumps(report,ensure_ascii=False,indent=2),"utf8")
    return report


if __name__=="__main__":
    cli=argparse.ArgumentParser(description=__doc__);cli.add_argument("out",type=Path)
    prepare(cli.parse_args().out.resolve())
