"""Read the Player's flat frame buffer without copying unneeded vertices."""
from pathlib import Path
import json, numpy as np

ZONE=("Other","LeftFoot","RightFoot","LeftShin","RightShin")

class Cloud:
    def __init__(self,stem):
        self.stem=Path(stem)
        self.data=json.loads(self.stem.with_suffix(".json").read_text("utf-8-sig"))
        self.parts=self.data["parts"]
        self.materials=[]
        self.chunks=[]
        zones=[]
        vertex=0
        with self.stem.with_suffix(".top").open("rb") as top:
            for part in self.parts:
                n=part["vertexCount"]
                zones.append(np.fromfile(top,"u1",n))
                for k,count in enumerate(part["triangleCounts"]):
                    tri=np.fromfile(top,"<i4",3*count).reshape(-1,3)
                    if not count:continue
                    if tri.min()<0 or tri.max()>=n:raise ValueError("Out of range triangle")
                    name=part["materials"][k] if k<len(part["materials"]) else part["renderer"]
                    self.materials.append((part["actor"],name,part["renderer"],k))
                    self.chunks.append(tri+vertex)
                vertex+=n
            if top.read(1):raise ValueError("Trailing topology bytes")
        self.zones=np.concatenate(zones)
        self.world=np.memmap(self.stem.with_suffix(".world"),"<f4","r",shape=(self.data["duration"],vertex,3))
        self.joints=np.array([[p[c] for c in "xyz"] for p in self.data["jointPositions"]]).reshape(self.data["duration"],-1,3)
        self.names=self.data["joints"]
        self.fps=self.data["fps"]

    def points(self,tick,zone):
        return self.world[tick,self.zones==ZONE.index(zone)]
