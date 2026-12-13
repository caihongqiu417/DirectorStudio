"""Build editable calibration accompaniments from pinned external code. All generated data stays on C:."""
from collections import defaultdict, deque
from hashlib import sha256
import json
from pathlib import Path
import subprocess
import sys
from urllib.request import urlretrieve
from zipfile import ZipFile

OUT = Path("C:/Users/26349/Documents/SkillStudioDev/contrib/avcheck")
TOOLS = OUT / "reference-tools"
QUALITY = OUT / "quality"
REV = "c52943c31aa1e64fa9b5313620d5065f91c22773"
MMA = TOOLS / ("mma-" + REV)
WHEEL = TOOLS / "mido-1.3.3-py3-none-any.whl"


def fetch(path, url, fingerprint):
    if not path.is_file() or sha256(path.read_bytes()).hexdigest() != fingerprint:
        urlretrieve(url, path)
    if sha256(path.read_bytes()).hexdigest() != fingerprint:
        raise ValueError(f"Unexpected digest for {path.name}")


def tools():
    TOOLS.mkdir(parents=True, exist_ok=True)
    archive = TOOLS / "mma.zip"
    fetch(archive, "https://codeload.github.com/infojunkie/mma/zip/" + REV,
          "402673c45ff51c6acaaceb1b60f1d919f308af8922d30b8e1d466f51f4eb5baa")
    with ZipFile(archive) as z:
        for member in z.infolist():
            parts = Path(member.filename).parts
            if len(parts) >= 2 and parts[1] in {"mma.py", "MMA", "includes", "lib", "LICENSE"}:
                z.extract(member, TOOLS)
    fetch(WHEEL, "https://files.pythonhosted.org/packages/fd/28/45deb15c11859d2f10702b32e71de9328a9fa494f989626916db39a9617f/mido-1.3.3-py3-none-any.whl",
          "01033c9b10b049e4436fca2762194ca839b09a4334091dd3c34e7f4ae674fd8a")
    sys.path.insert(0, str(WHEEL))


PARTS = {"lead": ("flute", .7, -.18), "pluck": ("felt", 1, -.27), "bow": ("strings", .72, .23),
         "bass": ("finger", .94, 0), "drum": ("skin", .88, .05), "answer": ("harp", .86, .33)}


def voice(channel, program):
    if channel == 9:
        return "drum"
    if 32 <= program < 40:
        return "bass"
    if 40 <= program < 52:
        return "bow"
    if 24 <= program < 32 or 104 <= program < 112:
        return "answer"
    if 56 <= program < 80 or program == 22:
        return "lead"
    return "pluck"


def editable(path, style, study):
    from mido import MidiFile
    mid = MidiFile(path)
    bars = len(study["chords"])
    sections = [{"id": f"s{i//4+1}", "name": f"第 {i+1} 至 {min(i+4,bars)} 小节",
                 "bars": min(4, bars-i), "density": 1, "gain": 1, "mix": dict.fromkeys(PARTS, 1),
                 "notes": {part: [] for part in PARTS}} for i in range(0, bars, 4)]
    imported = 0
    adjustments = defaultdict(int)
    for track in mid.tracks:
        tick = 0
        programs = defaultdict(int)
        active = defaultdict(deque)
        for msg in track:
            tick += msg.time
            if msg.type == "program_change":
                programs[msg.channel] = msg.program
            if msg.type == "note_on" and msg.velocity:
                active[msg.channel, msg.note].append((tick, msg.velocity, programs[msg.channel]))
            elif msg.type in {"note_off", "note_on"} and active[msg.channel, msg.note]:
                start, velocity, program = active[msg.channel, msg.note].popleft()
                at = start / mid.ticks_per_beat
                section = int(at // 16)
                if at >= bars * 4:
                    raise ValueError("Unexpected note outside the study")
                part = voice(msg.channel, program)
                midi = min(96, max(24, msg.note))
                length = (tick-start)/mid.ticks_per_beat
                bounded = min(8, max(.04, length))
                if bounded != length:
                    adjustments["duration"] += 1
                if midi != msg.note:
                    adjustments["pitch"] += 1
                sections[section]["notes"][part].append([round(at-16*section, 6), midi, round(bounded, 6), round(velocity/127, 6)])
                imported += 1
        if any(active.values()):
            raise ValueError("Unclosed MIDI notes")
    for section in sections:
        for notes in section["notes"].values():
            notes.sort()
    recipe = {"format":"starweave/music@1", "title":style["name"], "seed":201,"bpm":study["tempo"],"beatsPerBar":4,
              "room":.23,"master":.88,"response":1,"humanize":0,"loop":{"startBar":0,"endBar":bars},
              "sections":sections,"layers":{p:dict(zip(("instrument","gain","pan"), v)) for p,v in PARTS.items()}}
    return recipe, {"notes":imported,"bounded":dict(adjustments)}


def main():
    tools()
    QUALITY.mkdir(parents=True, exist_ok=True)
    config = json.loads(Path(__file__).with_name("references.json").read_text(encoding="utf-8-sig"))
    result = []
    for style in config["grooves"]:
        for study in config["studies"]:
            stem = style["id"] + "-" + study["id"]
            source = QUALITY / (stem+".mma")
            midi = QUALITY / (stem+".mid")
            source.write_text("\n".join(["RndSeed 201", "Tempo "+str(study["tempo"]), "Use "+style["library"]+".mma",
                                         "Groove "+style["groove"], *study["chords"], ""]), encoding="ascii")
            subprocess.run([sys.executable,"-B",str(MMA/"mma.py"),"-f",str(midi),str(source)],cwd=MMA,check=True)
            recipe, stats = editable(midi, style, study)
            doc = {"format":"avcheck/listen@1","lane":"music","kind":"contact","study":study["id"],"recipe":recipe}
            (QUALITY/(stem+".listen.json")).write_text(json.dumps(doc, ensure_ascii=False, indent=2),encoding="utf-8")
            result.append({"id":stem,"groove":style["groove"],"study":study["id"],**stats})
    (QUALITY/"import.json").write_text(json.dumps(result,indent=2),encoding="utf-8")


if __name__ == "__main__":
    main()
