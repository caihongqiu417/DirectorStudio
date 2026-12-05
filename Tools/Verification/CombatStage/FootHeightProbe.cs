using System;
using System.Collections;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Reflection;
using UnityEngine;

public sealed partial class StagePlayback
{
    internal Renderer[] HeightStudyParts(string id)=>actors[id].visible;
}

public sealed partial class DirectorApp
{
    internal Texture2D HeightStudyImage()=>CaptureMonitors(1,768,432,_=>{})[0];
}

public sealed class FootHeightProbe : MonoBehaviour
{
    sealed class Shoe {public SkinnedMeshRenderer skin;public int[] left,right;public Mesh baked=new Mesh();}
    [Serializable] class Row{public int frame;public float left,right,reverseMm;public Vector3 ankleL,ankleR,pelvis;}
    [Serializable] class ActorReport{public string name;public List<Row> frames=new List<Row>();}
    [Serializable] class Report{public string title;public List<ActorReport> actors=new List<ActorReport>();}
    DirectorApp app;
    string folder;
    List<Shoe> Shoes(string id)
    {
        var rig=app.Stage.PoseRigForActor(id);var legs=new[]{rig.Bone("LeftFoot"),rig.Bone("RightFoot")};
        var shoes=new List<Shoe>();
        foreach(var skin in app.Stage.HeightStudyParts(id).OfType<SkinnedMeshRenderer>()){
            if(!skin.enabled || !skin.gameObject.activeInHierarchy)continue;
            var bones=skin.bones;var weights=skin.sharedMesh.boneWeights;
            int[] Indices(Transform foot){
                var related=Array.ConvertAll(bones,b=>b&&(b==foot||b.IsChildOf(foot)));
                if(!Array.Exists(related,v=>v))return Array.Empty<int>();
                var indices=new List<int>();
                for(int i=0;i<weights.Length;i++){
                    var w=weights[i];float sum=(related[w.boneIndex0]?w.weight0:0)+(related[w.boneIndex1]?w.weight1:0)+
                        (related[w.boneIndex2]?w.weight2:0)+(related[w.boneIndex3]?w.weight3:0);
                    if(sum>=.5f)indices.Add(i);
                }
                return indices.ToArray();
            }
            var left=Indices(legs[0]);var right=Indices(legs[1]);if(left.Length+right.Length==0)continue;
            shoes.Add(new Shoe{skin=skin,left=left,right=right});
        }
        return shoes;
    }

    void Measure(string path,string name)
    {
        app.OpenPath(path);var doc=app.Project;
        var shoes=doc.actors.Select(a=>Shoes(a.id)).ToArray();var report=new Report{title=doc.title};
        foreach(var actor in doc.actors)report.actors.Add(new ActorReport{name=actor.name});
        for(int frame=0;frame<doc.duration;frame++){
            app.Seek(frame);
            for(int i=0;i<doc.actors.Count;i++){
                var rig=app.Stage.PoseRigForActor(doc.actors[i].id);
                var row=new Row{frame=frame,left=100,right=100,pelvis=rig.Bone("Pelvis").position,
                    ankleL=rig.Bone("LeftFoot").position,ankleR=rig.Bone("RightFoot").position};
                foreach(var shoe in shoes[i]){
                    shoe.skin.BakeMesh(shoe.baked,false);
                    var v=shoe.baked.vertices;
                    float Lowest(int[] list,float current){
                        var matrix=shoe.skin.localToWorldMatrix;
                        foreach(int j in list)current=Mathf.Min(current,matrix.MultiplyPoint3x4(v[j]).y);
                        return current;
                    }
                    row.left=Lowest(shoe.left,row.left);row.right=Lowest(shoe.right,row.right);
                }
                report.actors[i].frames.Add(row);
            }
            var image=app.HeightStudyImage();File.WriteAllBytes(Path.Combine(folder,name+"-"+frame.ToString("000")+".png"),image.EncodeToPNG());DestroyImmediate(image);
        }
        for(int f=doc.duration-1;f>=0;f--){
            app.Seek(f);for(int i=0;i<doc.actors.Count;i++){
                var rig=app.Stage.PoseRigForActor(doc.actors[i].id);var row=report.actors[i].frames[f];
                row.reverseMm=1000*Mathf.Max(Vector3.Distance(row.ankleL,rig.Bone("LeftFoot").position),
                    Vector3.Distance(row.ankleR,rig.Bone("RightFoot").position),Vector3.Distance(row.pelvis,rig.Bone("Pelvis").position));
            }
        }
        foreach(var shoesForActor in shoes)foreach(var shoe in shoesForActor)DestroyImmediate(shoe.baked);
        File.WriteAllText(Path.Combine(folder,name+".json"),JsonUtility.ToJson(report));
    }

    void MaskChecks(string path)
    {
        app.OpenPath(path);var doc=app.Project;var log=new List<string>();
        foreach(var actor in doc.actors)foreach(var motion in doc.importedMotions){
            var binding=app.Stage.BindRehearsal(actor,motion);
            var method=binding.GetType().GetMethod("SupportOffsets",BindingFlags.Instance|BindingFlags.NonPublic);
            if(method.ReturnType!=typeof(bool))continue;
            object active=method.Invoke(binding,new object[]{.75f,0f,Vector3.zero,Vector3.zero,Vector2.zero,Vector2.zero});
            log.Add(actor.name+" "+motion.name+" 单一地面基准 "+active);
            if((motion.name.Contains("上下楼梯")||motion.name.Contains("跑步上坡"))&&(bool)active)throw new Exception("将高度不同的落脚点当作同一地面");
        }

        var walk=doc.importedMotions.First(m=>m.name=="由站立起步");
        var lower=new Vector3[2,36,3];var wrists=new Vector3[2,36];float maxFloor=0,maxArm=0;
        foreach(var region in new[]{ActionRegion.Legacy,ActionRegion.UpperBody,ActionRegion.FullBody}){
            app.Edit("切换实录遮罩",()=>{
                foreach(var actor in doc.actors){
                    actor.actions.Clear();
                    if(region!=ActionRegion.Legacy)actor.actions.Add(new ActionCue{region=region,clip=walk.asset,start=0,length=36,blend=0,sourceSeconds=.2f});
                }
            });
            var full=new List<Vector3>();
            for(int f=0;f<36;f++){
                app.Seek(f);for(int i=0;i<doc.actors.Count;i++){
                    var rig=app.Stage.PoseRigForActor(doc.actors[i].id);var hand=rig.Bone("LeftHand").position;
                    var points=new[]{rig.Bone("Pelvis").position,rig.Bone("LeftFoot").position,rig.Bone("RightFoot").position};
                    if(region==ActionRegion.Legacy){wrists[i,f]=hand;for(int j=0;j<3;j++)lower[i,f,j]=points[j];}
                    else if(region==ActionRegion.UpperBody){
                        maxArm=Mathf.Max(maxArm,Vector3.Distance(wrists[i,f],hand));
                        for(int j=0;j<3;j++)maxFloor=Mathf.Max(maxFloor,Vector3.Distance(lower[i,f,j],points[j]));
                    }else full.AddRange(points);
                }
            }
            if(region==ActionRegion.FullBody){
                for(int f=35;f>=0;f--){
                    app.Seek(f);for(int i=0;i<doc.actors.Count;i++){
                        var rig=app.Stage.PoseRigForActor(doc.actors[i].id);int baseIndex=(f*doc.actors.Count+i)*3;
                        foreach(var joint in new[]{"Pelvis","LeftFoot","RightFoot"})
                            if(Vector3.Distance(full[baseIndex++],rig.Bone(joint).position)>.0001f)throw new Exception("全身起步倒拖不一致");
                    }
                }
                app.Edit("导演整条走位提高四十二厘米",()=>{
                    foreach(var actor in doc.actors){
                        actor.position.y+=.42f;foreach(var key in actor.path)key.position.y+=.42f;
                    }
                });
                float maxRouteError=0;
                for(int f=0;f<36;f++){
                    app.Seek(f);
                    for(int i=0;i<doc.actors.Count;i++){
                        var rig=app.Stage.PoseRigForActor(doc.actors[i].id);int baseIndex=(f*doc.actors.Count+i)*3;
                        foreach(var joint in new[]{"Pelvis","LeftFoot","RightFoot"})
                            maxRouteError=Mathf.Max(maxRouteError,Vector3.Distance(full[baseIndex++]+Vector3.up*.42f,rig.Bone(joint).position));
                    }
                }
                log.Add("走位沿 Y 提高 42 cm，鞋踝与骨盆偏离作者指定位移(mm) "+(maxRouteError*1000));
                if(maxRouteError>.001f)throw new Exception("导演高度被落地校正抵消 "+maxRouteError);
            }
        }
        if(maxFloor>.0001f || maxArm<.01f)throw new Exception("上身遮罩影响脚或未产生动作");
        log.Add("双骨架上身遮罩 下身差(mm) "+(maxFloor*1000)+" 上身手腕最大位移(m) "+maxArm+" 全身36帧倒拖一致");
        app.Edit("移除源右踝映射",()=>ImportedActorSettings.Set(walk.joints,"RightFoot",ImportedActorSettings.Disabled));
        foreach(var actor in doc.actors){
            var binding=app.Stage.BindRehearsal(actor,walk);var method=binding.GetType().GetMethod("SupportOffsets",BindingFlags.Instance|BindingFlags.NonPublic);
            if(method.ReturnType==typeof(bool) && (bool)method.Invoke(binding,new object[]{.75f,0f,Vector3.zero,Vector3.zero,Vector2.zero,Vector2.zero}))
                throw new Exception("缺足踝映射时仍调整了鞋底");
        }
        log.Add("两副骨架缺少右脚映射时保留原行为");
        File.WriteAllLines(Path.Combine(folder,"回归.txt"),log);
    }
    void TimeStockSeek(string path)
    {
        app.OpenPath(path);var doc=app.Project;var elapsed=new System.Diagnostics.Stopwatch();
        var times=new List<double>();
        for(int pass=0;pass<10;pass++){
            elapsed.Restart();
            for(int f=0;f<doc.duration;f++)app.Seek(f);
            elapsed.Stop();
            if(pass>=2)times.Add(elapsed.Elapsed.TotalMilliseconds/doc.duration);
        }
        File.WriteAllLines(Path.Combine(folder,"每帧时间毫秒.txt"),times.Select(t=>t.ToString("F4")));
    }

    IEnumerator Start()
    {
        yield return null;
        try{
            app=GetComponent<DirectorApp>();folder=Environment.GetEnvironmentVariable("FOOT_HEIGHT_OUTPUT");
            if(Environment.GetEnvironmentVariable("FOOT_HEIGHT_TIMING")=="1"){
                TimeStockSeek(Environment.GetEnvironmentVariable("FOOT_HEIGHT_COMBAT"));
                Application.Quit();yield break;
            }
            Measure(Environment.GetEnvironmentVariable("FOOT_HEIGHT_COMBAT"),"combat");
            Measure(Environment.GetEnvironmentVariable("FOOT_HEIGHT_JUMP"),"jump");
            MaskChecks(Environment.GetEnvironmentVariable("FOOT_HEIGHT_MASK"));
            Application.Quit();
        }catch(Exception e){Debug.LogException(e);Application.Quit(1);}
    }
}
