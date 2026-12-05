using System;
using System.Collections;
using System.Collections.Generic;
using System.IO;
using UnityEngine;

// 在 Windows Player 的私有副本调用工作台使用的操作，再从现场读取持有人和道具位置。
public sealed class PropRecastProbe : MonoBehaviour
{
    [Serializable] class Sample
    {
        public int frame;
        public string owner;
        public float gap;
        public Vector3 position;
        public Quaternion orientation;
    }

    [Serializable] class Take
    {
        public string name,asset,id,giverHand,receiverHand;
        public int transferFrame;
        public Vector3 give,take,extent;
        public float maxRewindMm,maxRewindDegrees;
        public List<Sample> samples=new List<Sample>();
    }

    [Serializable] class Report { public List<Take> takes=new List<Take>(); }

    DirectorApp app;
    string folder;
    const string Prop="keepsake";

    static void Require(bool pass,string message)
    {
        if(!pass)throw new InvalidOperationException(message);
    }

    StageProp Item => app.Project.props.Find(p=>p.id==Prop);

    void Save(string name)
    {
        var path=Path.Combine(folder,name+".director");
        app.SavePath(path);
        Require(app.ProjectPath==path && File.Exists(path),app.Status);
    }

    void Measure(string name,Report report)
    {
        var cue=app.Project.handoffs[0];
        var root=GetComponent<SetDesigner>().PropTransform(Prop);
        var take=new Take{name=name,asset=Item.asset,id=Item.id,transferFrame=cue.frame,giverHand=cue.giverHand,receiverHand=cue.receiverHand};
        Require(PropSockets.Find(Item,cue.giverPalmSocket,out var giver),"缺给方握面");
        Require(PropSockets.Find(Item,cue.receiverPalmSocket,out var receiver),"缺接方握面");
        take.give=giver.position;take.take=receiver.position;
        // 在道具局部量实际顶点，避免把两次不同的手腕朝向算成尺寸变化。
        var positions=new List<Vector3>();var faces=new List<int>();
        foreach(var mesh in root.GetComponentsInChildren<MeshFilter>()){
            var mr=mesh.GetComponent<MeshRenderer>();
            if(!mr || !mr.enabled || !mesh.sharedMesh || !mesh.sharedMesh.isReadable)continue;
            int start=positions.Count;
            foreach(var point in mesh.sharedMesh.vertices)
                positions.Add(root.InverseTransformPoint(mesh.transform.TransformPoint(point)));
            foreach(var index in mesh.sharedMesh.triangles)faces.Add(start+index);
        }
        Require(positions.Count>0,"道具缺有效网格");
        var local=new Bounds(positions[0],Vector3.zero);
        foreach(var p in positions)local.Encapsulate(p);
        take.extent=local.size;
        using(var stream=new BinaryWriter(File.Create(Path.Combine(folder,name+"-三角面.bin")))){
            stream.Write(positions.Count);stream.Write(faces.Count);
            foreach(var p in positions){stream.Write(p.x);stream.Write(p.y);stream.Write(p.z);}
            foreach(int index in faces)stream.Write(index);
        }

        for(int frame=0;frame<app.Project.duration;frame++){
            app.Seek(frame);
            Require(app.Stage.TryGetContact(cue.id,out var state) && state.hasPoint,"无交接读数 "+name+" "+frame);
            var sample=new Sample{frame=frame,owner=state.owner,gap=state.error,position=root.position,orientation=root.rotation};
            take.samples.Add(sample);
            Require(sample.owner==(frame<cue.frame?cue.giver:cue.receiver),name+" 第 "+frame+" 帧 "+state.description);
        }
        for(int frame=app.Project.duration-1;frame>=0;frame--){
            app.Seek(frame);
            var original=take.samples[frame];
            Require(app.Stage.TryGetContact(cue.id,out var state)&&state.owner==original.owner,"倒播持有人变化");
            take.maxRewindMm=Mathf.Max(take.maxRewindMm,1000*Vector3.Distance(root.position,original.position));
            take.maxRewindDegrees=Mathf.Max(take.maxRewindDegrees,Quaternion.Angle(root.rotation,original.orientation));
        }
        Require(take.maxRewindMm<.2f && take.maxRewindDegrees<.08f,"倒拖未还原道具姿态");
        report.takes.Add(take);
    }

    void Fit(bool giver,float localHeight)
    {
        var cue=app.Project.handoffs[0];
        var root=GetComponent<SetDesigner>().PropTransform(Prop);
        // 由同一条视口三角面拾取路径取得局部握点，射线从把手或对侧杯壁的外面投向道具。
        var side=giver?Vector3.left:Vector3.right;
        var ray=new Ray(root.TransformPoint(Vector3.up*localHeight+side*.36f),root.TransformDirection(-side));
        Require(app.TryPickSocketSurface(Prop,ray,out var p,out var n),"没有击中实际握面");
        app.SetHandoffGripSurface(cue.id,giver,p,n);
        Require(PropSockets.Find(Item,giver?cue.giverPalmSocket:cue.receiverPalmSocket,out var point) &&
                Vector3.Distance(p,point.position)<.0001f,"未更新已命名的实例握面");
    }

    IEnumerator Start()
    {
        yield return null;
        folder=Environment.GetEnvironmentVariable("PROP_RECAST_OUTPUT");
        if(string.IsNullOrEmpty(folder))yield break;
        try{
            app=GetComponent<DirectorApp>();
            var report=new Report();
            if(Environment.GetEnvironmentVariable("PROP_RECAST_EXISTING")=="1"){
                foreach(string name in new[]{"罗盘","青釉杯"}){
                    app.OpenPath(Path.Combine(folder,name+".director"));
                    Measure(name,report);
                }
                File.WriteAllText(Path.Combine(folder,"现场读数.json"),JsonUtility.ToJson(report,true));
                Application.Quit(0);yield break;
            }
            var cue=app.MakeHandoff(Item,"Einar","Sintel",0);
            cue.frame=24;cue.approach=19;cue.release=16;
            cue.giverPalmSocket="offer";cue.receiverPalmSocket="receive";
            cue.giverGripPose=cue.receiverGripPose="Hold";
            cue.giverGripWeight=cue.receiverGripWeight=.45f;
            app.Edit("命名道具两侧的掌面",()=>{
                PropSockets.Set(Item,new PropSocket("offer","递出握面",cue.gripLocal,cue.giverGripNormal));
                PropSockets.Set(Item,new PropSocket("receive","接手握面",cue.receiverGripLocal,cue.receiverGripNormal));
            });
            app.SaveHandoff(cue);
            Fit(true,0);Fit(false,0);
            Save("罗盘");Measure("罗盘",report);

            string original=JsonUtility.ToJson(app.Project);
            string oldAsset=Item.asset;
            string replacement=PropGlb.Import(Environment.GetEnvironmentVariable("PROP_RECAST_CUP"));
            int revision=app.Revision;
            app.ReplacePropAsset(Prop,replacement);
            Require(app.Revision==revision+1,"换道具未产生一次可撤销改动");
            Require(JsonUtility.ToJson(app.Project)==original.Replace(oldAsset,replacement),"换道具改动了其他导演设置");
            app.Undo();Require(JsonUtility.ToJson(app.Project)==original,"撤销未还原原有设置");
            app.Redo();Require(Item.asset==replacement,"重做后未换为杯");
            Fit(true,.051f);Fit(false,.051f);
            Save("青釉杯");
            app.OpenPath(Path.Combine(folder,"青釉杯.director"));
            Require(Item.asset==replacement,"重开后未载入杯");
            Measure("青釉杯",report);
            File.WriteAllText(Path.Combine(folder,"现场读数.json"),JsonUtility.ToJson(report,true));
            Debug.Log("PROP_RECAST_OK");Application.Quit(0);
        }catch(Exception e){Debug.LogException(e);Application.Quit(1);}
    }
}
