using System;
using System.IO;
using System.Linq;
using System.Collections.Generic;
using UnityEngine;

public sealed partial class SurfaceGripProbe {
    [Serializable] class Check{public string name,detail;public float value,threshold;public bool pass;}
    [Serializable] class Actual {public string actor,prop,side,material;public bool calibrated;public int fingers;public float gapMm,skinDistanceMm,normalErrorDegrees,tangentErrorDegrees;public Vector3 point,normal,tangent;public int oldVisible,oldProjected,newVisible,newProjected;}
    [Serializable] class SurfaceReport {public List<Check> checks=new List<Check>();public List<Actual> cases=new List<Actual>();}
    SurfaceReport sr=new SurfaceReport();
    static void PickSurface(List<Part> parts,Vector3 origin,Vector3 direction,out Vector3 point,out Vector3 normal)
    {
        float nearest=float.PositiveInfinity;point=normal=Vector3.zero;
        foreach(var part in parts)for(int i=0;i<part.indices.Count;i+=3){
            var a=part.positions[part.indices[i]];var b=part.positions[part.indices[i+1]];var c=part.positions[part.indices[i+2]];
            var u=b-a;var v=c-a;var h=Vector3.Cross(direction,v);float det=Vector3.Dot(u,h);if(Mathf.Abs(det)<1e-12f)continue;
            var z=origin-a;float y=Vector3.Dot(z,h)/det;var q=Vector3.Cross(z,u);float w=Vector3.Dot(direction,q)/det;
            if(y<0||w<0||y+w>1)continue;float t=Vector3.Dot(v,q)/det;if(t<0||t>=nearest)continue;nearest=t;
            point=origin+t*direction;normal=Vector3.Cross(u,v);normal/=normal.magnitude;if(Vector3.Dot(normal,direction)>0)normal=-normal;
        }if(float.IsInfinity(nearest))throw new Exception("测试射线未命中可见道具表面");
    }
    void Expect(string name,float value,float limit,string detail=""){sr.checks.Add(new Check{name=name,value=value,threshold=limit,pass=value<=limit,detail=detail});}
    static float SurfaceDistance(Vector3 p,Vector3 a,Vector3 b,Vector3 c)
    {
        var e=b-a;var f=c-a;var n=Vector3.Cross(e,f);
        float Dist(Vector3 x,Vector3 y){var v=y-x;return Vector3.Distance(p,x+v*Mathf.Clamp01(Vector3.Dot(p-x,v)/Mathf.Max(v.sqrMagnitude,1e-14f)));}
        if(n.sqrMagnitude>1e-17f&&Vector3.Dot(Vector3.Cross(e,p-a),n)>=0&&Vector3.Dot(Vector3.Cross(c-b,p-b),n)>=0&&Vector3.Dot(Vector3.Cross(a-c,p-c),n)>=0)
            return Mathf.Abs(Vector3.Dot(p-a,n.normalized));
        return Mathf.Min(Dist(a,b),Mathf.Min(Dist(b,c),Dist(c,a)));
    }
    float IndependentPalm(string actor,string side,Vector3 p)
    {
        var wrist=app.Stage.GripQaActor(actor);var temp=new Mesh();float nearest=100;
        try{
            foreach(var skin in wrist.GetComponentsInChildren<SkinnedMeshRenderer>()){
                if(!skin.enabled||skin.sharedMesh==null||!skin.sharedMesh.isReadable)continue;
                skin.BakeMesh(temp,true);var v=temp.vertices;var world=skin.localToWorldMatrix;for(int i=0;i<v.Length;i++)v[i]=world.MultiplyPoint3x4(v[i]);
                var ix=temp.triangles;for(int k=0;k<ix.Length;k+=3){
                    var a=v[ix[k]];var b=v[ix[k+1]];var c=v[ix[k+2]];if((a-p).sqrMagnitude>.07f*.07f&&(b-p).sqrMagnitude>.07f*.07f&&(c-p).sqrMagnitude>.07f*.07f)continue;
                    nearest=Mathf.Min(nearest,SurfaceDistance(p,a,b,c));
                }
            }
        }finally{Destroy(temp);}return nearest;
    }
    void PhotoGrip(string name,SurfaceGripReport data,Actual record=null,bool legacy=false)
    {
        var cam=app.Stage.FilmCamera;var before=cam.transform.position;var rot=cam.transform.rotation;var fl=cam.focalLength;var ap=cam.aperture;var fd=cam.focusDistance;
        var focus=data.palmPoint+data.palmNormal*.025f;
        var dir=(data.palmNormal*.36f+data.palmTangent*.1f+Vector3.Cross(data.palmNormal,data.palmTangent)*.85f+Vector3.up*.36f).normalized;
        cam.transform.SetPositionAndRotation(focus+dir*.43f,Quaternion.LookRotation(-dir,Vector3.up));cam.focalLength=36;cam.aperture=20;cam.focusDistance=.43f;
        var save=cam.targetTexture;var active=RenderTexture.active;var rect=cam.rect;
        var rt=RenderTexture.GetTemporary(800,500,24,RenderTextureFormat.ARGB32,RenderTextureReadWrite.sRGB);var tex=new Texture2D(800,500,TextureFormat.RGB24,false);
        try{cam.targetTexture=rt;cam.rect=new Rect(0,0,1,1);cam.Render();RenderTexture.active=rt;tex.ReadPixels(new Rect(0,0,800,500),0,0);tex.Apply();File.WriteAllBytes(Path.Combine(this.dir,name+".png"),tex.EncodeToPNG());
            if(record!=null){
                var v=app.MeasurePropVisibility(app.Project.props[0].id,10);if(legacy){record.oldProjected=v.projectedPixels;record.oldVisible=v.visiblePixels;}else{record.newProjected=v.projectedPixels;record.newVisible=v.visiblePixels;}
                File.WriteAllBytes(Path.Combine(this.dir,name+"-深度.png"),v.image.EncodeToPNG());Destroy(v.image);
            }}
        finally{cam.targetTexture=save;cam.rect=rect;RenderTexture.active=active;RenderTexture.ReleaseTemporary(rt);Destroy(tex);cam.transform.SetPositionAndRotation(before,rot);cam.focalLength=fl;cam.aperture=ap;cam.focusDistance=fd;}
    }
    void SurfaceChecks()
    {
        string story=Environment.GetEnvironmentVariable("GRIP_PROJECT");
        foreach(string fixture in new[]{"单人罗盘","单人杯柄","外部VRM杯柄","单腕无指杯柄"}){
            app.OpenPath(Path.Combine(dir,fixture+".director"));var doc=app.Project;var actor=doc.actors[0];var item=doc.props[0];prop=app.GetComponent<SetDesigner>().PropTransform(item.id);
            string joint=fixture=="单人罗盘"?"LeftHand":"RightHand";string side=joint=="LeftHand"?"Left":"Right";
            app.Seek(10);var src=GetProp();var verts=src.SelectMany(v=>v.positions).ToArray();bool compass=fixture=="单人罗盘";
            // 罗盘取背面靠边；杯取把手外侧中间高度的网格顶点。方向在道具自身坐标中。
            Vector3 wanted=compass?new Vector3(.040f,0,-.007f):new Vector3(.069f,.054f,0);Vector3 local=verts.OrderBy(v=>(v-wanted).sqrMagnitude).First();
            if(!compass){
                float sxAll=Mathf.Abs(verts.Min(v=>v.x))>Mathf.Abs(verts.Max(v=>v.x))?-1:1;
                wanted.x=.073f*sxAll;local=verts.OrderBy(v=>(v-wanted).sqrMagnitude).First();
                var handle=src.Where(x=>(x.node+" "+x.mesh).ToLowerInvariant().Contains("handle")).ToList();
                if(handle.Count>0){var hp=handle.SelectMany(x=>x.positions).ToList();float sx=hp.Average(x=>x.x)>0?1:-1;wanted.x=.075f*sx;local=hp.OrderBy(v=>(v-wanted).sqrMagnitude).First();}
            }
            Vector3 normal=compass?Vector3.back:new Vector3(Mathf.Sign(local.x),0,0),tangent=compass?Vector3.up:Vector3.down;
            PickSurface(src,wanted+normal*.20f,-normal,out local,out normal);
            void Dump(string suffix){
                var frame=new Frame{frame=10,owner=actor.id,scale=prop.lossyScale,prop=GetProp()};frame.hands.Add(Skin(actor.id,side));File.WriteAllText(Path.Combine(dir,fixture+"-"+suffix+".json"),JsonUtility.ToJson(frame));
            }
            var legacy=new PropWear{id="old",actor=actor.id,joint=joint,start=4,end=38};
            item.wear.Add(legacy);app.Seek(10);Dump("原点贴腕");item.wear.Remove(legacy);
            var cue=new PropWear{surfaceGrip=true,actor=actor.id,joint=joint,start=4,end=38,gripPoint=local,gripNormal=normal,gripTangent=tangent,palmGap=.003f,gripRoll=27,gripPose="Hold",gripWeight=.45f};
            bool ok=app.SetSurfaceWear(item,"",cue,out string issue);Expect(fixture+" 创建",ok?0:1,0,issue);if(!ok)continue;
            app.Seek(10);app.Stage.TrySurfaceGrip(item.id,out var r);Expect(fixture+" 生效",r.applied?0:1,0,r.detail);
            prop=app.GetComponent<SetDesigner>().PropTransform(item.id);
            float skin=IndependentPalm(actor.id,side,r.palmPoint)*1000;var r0=new Actual{actor=actor.asset,side=side,prop=item.asset,calibrated=r.skinCalibrated,fingers=r.fingers,material=r.detail,gapMm=r.gap*1000,skinDistanceMm=skin,
                normalErrorDegrees=Vector3.Angle(-r.palmNormal,r.propNormal),tangentErrorDegrees=Vector3.Angle(Quaternion.AngleAxis(27,-r.palmNormal)*r.palmTangent,r.propTangent),point=r.palmPoint,normal=r.palmNormal,tangent=r.palmTangent};sr.cases.Add(r0);
            Expect(fixture+" 净距误差 / mm",Mathf.Abs(r.gap*1000-3),.08f);Expect(fixture+" 法线/切向角差 / 度",Mathf.Max(r0.normalErrorDegrees,r0.tangentErrorDegrees),.08f);
            if(r.skinCalibrated)Expect(fixture+" 独立 BakeMesh 掌垫距皮肤 / mm",skin,.5f);
            if(fixture=="单腕无指杯柄")Expect("缺指合法，回执无假指骨",r.fingers==0?0:1,0,r.detail);
            else if(fixture.Contains("VRM")||compass)Expect(fixture+" 从实际蒙皮标定",r.skinCalibrated?0:1,0,r.detail);
            PhotoGrip(fixture,r);
            Dump("握型45");var savedCue=item.wear[0];savedCue.gripPose="Keep";app.Seek(10);Dump("新表面原手");
            PhotoGrip(fixture+"-新表面原手",r,r0);item.wear[0]=legacy;app.Seek(10);PhotoGrip(fixture+"-原点贴腕",r,r0,true);
            item.wear[0]=savedCue;savedCue.gripPose="Hold";app.Seek(10);
            if(compass){var frame=new Frame{frame=10,owner=actor.id,scale=prop.lossyScale,prop=GetProp()};frame.hands.Add(Skin(actor.id,side));File.WriteAllText(Path.Combine(dir,"08单手罗盘蒙皮.json"),JsonUtility.ToJson(frame));}
            var p10=prop.position;var q10=prop.rotation;app.Seek(30);float move=Vector3.Distance(p10,prop.position);Expect(fixture+" 走位时跟随",move>.10f?0:1,0,move.ToString("F3")+" m");
            app.Seek(2);Expect(fixture+" 区间外释放",app.Stage.TrySurfaceGrip(item.id,out _)?1:0,0);app.Seek(10);
            Expect(fixture+" 倒拖道具位置 / mm",Vector3.Distance(p10,prop.position)*1000,.03f);Expect(fixture+" 倒拖朝向 / 度",Quaternion.Angle(q10,prop.rotation),.06f);
            app.Undo();app.Seek(10);Expect(fixture+" 撤销",app.Stage.TrySurfaceGrip(item.id,out _)?1:0,0);app.Redo();app.Seek(10);Expect(fixture+" 重做",app.Stage.TrySurfaceGrip(item.id,out _)?0:1,0);
            string copy=Path.Combine(dir,fixture+"-复开.director");app.SavePath(copy);app.OpenPath(copy);app.Seek(10);prop=app.GetComponent<SetDesigner>().PropTransform(item.id);
            Expect(fixture+" 重开道具位置 / mm",Vector3.Distance(p10,prop.position)*1000,.03f);
        }
        app.OpenPath(story);var cp=app.Project.props.Find(x=>x.id=="compass");app.Seek(63);
        app.AddSurfaceWear(cp,"receiver","LeftHand",Vector3.zero,Vector3.back,Vector3.up,0,85,out _);app.Seek(63);
        app.Stage.TrySurfaceGrip("compass",out var blocked);app.Stage.TryGetContact("pass",out var handoff);
        Expect("同物交接优先",!blocked.applied&&blocked.detail.Contains("交接")&&handoff.owner=="receiver"?0:1,0,blocked.detail);
        File.WriteAllText(Path.Combine(dir,"08单手持握实测.json"),JsonUtility.ToJson(sr,true));
        if(sr.checks.Any(c=>!c.pass))throw new Exception("持握回归存在未达标项目，请查 JSON。");
    }
}
