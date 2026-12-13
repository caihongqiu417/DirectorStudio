using System;
using System.IO;
using UnityEngine;
using UnityEngine.Rendering;

namespace SkillStudio
{
    // Sequential, CPU-decoded replay. Advance exactly once per work frame.
    public sealed class SkillMeshClip : IDisposable
    {
        readonly BinaryReader data;
        public readonly int Frames,Fps,Width,Height;
        public readonly Vector3 Pivot;
        public readonly float Span,Tilt;
        int remaining;
        Vector3 Position() => new Vector3(-data.ReadSingle(),data.ReadSingle(),data.ReadSingle());
        public SkillMeshClip(string path)
        {
            data=new BinaryReader(File.OpenRead(path));
            try{
                if(data.ReadUInt32()!=0x31304753)throw new InvalidDataException("Expected SG01");
                Frames=data.ReadInt32();Fps=data.ReadInt32();
                Width=data.ReadInt32();Height=data.ReadInt32();
                Pivot=Position();Span=data.ReadSingle();Tilt=data.ReadSingle();
                if(Frames<1||Frames>18000||Fps<1||Fps>120||Width<1||Width>4096||Height<1||Height>4096||
                    !(Span>0&&Span<100000)||!float.IsFinite(Tilt)||!float.IsFinite(Pivot.sqrMagnitude))
                    throw new InvalidDataException("Invalid header");
                remaining=Frames;
            }catch{data.Dispose();throw;}
        }
        public bool Advance(Mesh[] passes)
        {
            if(remaining<=0)return false;
            for(int k=0;k<3;k++){
                var mesh=passes[k];
                int nv=data.ReadInt32(),ni=data.ReadInt32();
                if(nv<0||nv>2000000||ni<0||ni>9000000||ni%3!=0||data.BaseStream.Length-data.BaseStream.Position<16L*nv+4L*ni)
                    throw new InvalidDataException("Invalid mesh section");
                mesh.Clear();
                if(nv==0&&ni==0)continue;
                var p=new Vector3[nv];
                var c=new Color32[nv];
                var indices=new int[ni];
                for(int i=0;i<nv;i++){
                    p[i]=Position();
                    if(!float.IsFinite(p[i].sqrMagnitude))throw new InvalidDataException("Invalid position");
                    c[i]=new Color32(data.ReadByte(),data.ReadByte(),data.ReadByte(),data.ReadByte());
                }
                for(int i=0;i<ni;i++){
                    int value=data.ReadInt32();
                    if(value<0||value>=nv)throw new InvalidDataException("Invalid triangle");
                    indices[i]=value;
                }
                mesh.indexFormat=IndexFormat.UInt32;
                mesh.vertices=p;
                mesh.colors32=c;
                mesh.triangles=indices;
            }
            --remaining;
            return true;
        }
        public void Dispose()=>data.Dispose();
    }
}
