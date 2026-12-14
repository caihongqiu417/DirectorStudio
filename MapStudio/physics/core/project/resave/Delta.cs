using System;
using System.Collections;
using System.Collections.Generic;
using System.Linq;
using System.IO;
using UnityEngine;

public sealed partial class ReadbackProbe
{
    [Serializable] class Delta {
        public string op,sha;
        public int tick;
        public int[] triangles=new int[5];
        public float[] maximumMm=new float[5];
    }
    string phase;
    FileStream prior;
    readonly float[] incoming=new float[512*1024], baseline=new float[512*1024];
    byte[] priorFrame;
    Delta metric;
    void CompareTriangles(byte[] buffer,int length,int tick) {
        if(prior==null)return;
        prior.Position=(long)tick*priorFrame.Length;
        int offset=0;
        while(offset<priorFrame.Length){
            int n=prior.Read(priorFrame,offset,priorFrame.Length-offset);
            if(n==0)throw new EndOfStreamException();
            offset+=n;
        }
        if(length!=priorFrame.Length)throw new InvalidDataException("Changed byte count");
        using var current=new BinaryReader(new MemoryStream(buffer,0,length,false));
        using var original=new BinaryReader(new MemoryStream(priorFrame,false));
        int Integer(){
            int value=current.ReadInt32();
            if(original.ReadInt32()!=value)throw new InvalidDataException("Topology mismatch");
            return value;
        }
        if(Integer()!=tick)throw new InvalidDataException("Frame mismatch");
        metric=new Delta{op=phase,tick=tick};
        for(int group=0;group<5;group++){
            int n=Integer();
            for(int j=0;j<n;j++){
                int chars=Integer();
                if(!current.ReadBytes(chars).SequenceEqual(original.ReadBytes(chars)))throw new InvalidDataException("Material mismatch");
                int count=Integer();
                metric.triangles[group]+=count;
                int bytes=count*36;
                int start=(int)current.BaseStream.Position;
                Buffer.BlockCopy(buffer,start,incoming,0,bytes);
                Buffer.BlockCopy(priorFrame,start,baseline,0,bytes);
                float d=0;
                for(int k=0;k<count*9;k+=3){
                    float x=incoming[k]-baseline[k], y=incoming[k+1]-baseline[k+1], z=incoming[k+2]-baseline[k+2];
                    d=Math.Max(d,x*x+y*y+z*z);
                }
                metric.maximumMm[group]=Math.Max(metric.maximumMm[group],Mathf.Sqrt(d)*1000);
                current.BaseStream.Position+=bytes;
                original.BaseStream.Position+=bytes;
            }
        }
        if(current.BaseStream.Position!=length)throw new InvalidDataException("Unexpected data");
    }
    void SampleDelta(string label,bool full=false) {
        phase=label;
        var doc=app.Project;
        var cue=doc.handoffs.Single();
        var item=doc.props.Single(p=>p.id==cue.prop);
        var root=GetComponent<SetDesigner>().PropTransform(item.id);
        var skins=new List<List<SkinPart>>();
        try {
            foreach(var actor in doc.actors)
                foreach(var side in new[]{"Right","Left"})
                    skins.Add(Parts(app.Stage.ReadbackActor(actor.id),app.Stage.PoseRigForActor(actor.id).Bone(side+"Hand")));
            void Emit(BinaryWriter writer){
                foreach(var skin in skins)Near(writer,skin,default,true);
                PropGeometry(writer,root);
            }
            foreach(int t in full?Enumerable.Range(0,doc.duration):new[]{0,cue.frame,cue.carryEnd,44}){
                Seek(t,item,cue);
                string signature=Geometry(t,Emit);
                metric.sha=signature;
                File.AppendAllText(Path.Combine(folder,"delta.jsonl"),JsonUtility.ToJson(metric)+"\n");
            }
        } finally {
            foreach(var piece in skins.SelectMany(p=>p))Destroy(piece.baked);
        }
    }
    IEnumerator ReplayDelta(Job job){
        using var source=File.OpenRead(job.prop);
        prior=source;
        priorFrame=new byte[checked((int)(source.Length/app.Project.duration))];
        var cue=app.Project.handoffs.Single();
        app.Edit("改片名",()=>app.Project.title+=" · 复拍");
        app.Edit("道具关键帧",()=>app.Project.props.Single(p=>p.id==cue.prop).motion.Single(k=>k.frame==44).position.x+=.1f);
        SampleDelta("edit");
        app.Undo();app.Undo();app.Seek(cue.frame);
        app.OpenPackagePath(Path.Combine(folder,"bad.directorpack"));
        while(app.Packaging)yield return null;
        ReviewIO.failOnce=true;
        app.OpenPackagePath(Path.Combine(folder,"other.directorpack"));
        while(app.Packaging)yield return null;
        app.Redo();app.Redo();
        SampleDelta("after-error");
        app.OpenPackagePath(job.label);
        while(app.Packaging)yield return null;
        SampleDelta("reopened",true);
        app.OpenPackagePath(job.label);
        while(app.Packaging)yield return null;
        SampleDelta("again");
        prior=null;
    }
}
