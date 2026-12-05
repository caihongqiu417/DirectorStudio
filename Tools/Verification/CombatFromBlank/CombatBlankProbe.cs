using System;
using System.Collections;
using System.IO;
using System.Linq;
using System.Reflection;
using UnityEngine;

// 从无演员、无镜头的正式新建流程开始，复用面板新增演员、编排技能、摄影和打包的方法。
public sealed class CombatBlankProbe : MonoBehaviour
{
    DirectorApp app;
    string folder;
    void Check(bool ok,string label)
    {
        if(!ok)throw new Exception(label+"　"+app.Status);
        Debug.Log("COMBAT_BLANK_OK "+label);
    }
    void Place(string asset,ImportedActorSettings preset=null)
    {
        var desk=GetComponent<DirectorWorkbench>();
        typeof(DirectorWorkbench).GetMethod("ChooseCastModel",BindingFlags.Instance|BindingFlags.NonPublic)
            .Invoke(desk,new object[]{asset,preset});
    }

    IEnumerator Start()
    {
        yield return null;
        app=GetComponent<DirectorApp>();folder=Environment.GetEnvironmentVariable("COMBAT_BLANK");
        app.NewProject();
        CombatCue first=null,second=null;
        try{
            Check(app.Project.actors.Count==0&&app.Project.shots.Count==0&&app.Project.combatCues.Count==0,"空工程开始");
            Place("Knight");Place("Knight");
            first=app.MakeCombat(app.Project.actors[0],app.Project.actors[1],3,true);
            app.PrepareCombatMoves("cast",m=>app.AddCombat(first,true,m));
        }catch(Exception e){Fail(e);yield break;}
        while(app.ImportingBvh)yield return null;
        try{
            Check(app.Project.combatCues.Count==1 && app.Project.importedMotions.Count>=2,"从独立素材排入第一次施法和受击");
            app.Seek(first.recover);
            Check(app.Stage.TryGetCombat(first.id,out var hit)&&hit.kind=="Hit"&&hit.resolved,"首条技能可真正命中");
            // 保持鼠标按下，将整段移过原接触帧；此时应立即使用新弹道。
            int offset=first.recover;
            app.BeginDrag("整段移过原来的命中时刻");
            first.start+=offset;first.launch+=offset;first.impact+=offset;first.recover+=offset;
            app.PreviewDrag();app.Seek(first.recover);
            Check(app.Stage.TryGetCombat(first.id,out var later)&&later.kind=="Hit"&&later.impact==hit.impact+offset,
                "拖动过程中按新发出帧重判实际接触");
            app.EndDrag();app.Undo();first=app.Project.combatCues[0];
            var shot=app.AddCombatCamera(first);
            Check(shot!=null,"现场创建移动拍摄机位");
            shot.keys.Add(new CameraKey{frame=first.recover+1,focal=72});
            int shots=app.Project.shots.Count;
            Check(app.AddCombatCamera(first)==shot&&app.Project.shots.Count==shots&&shot.keys.Count==3&&shot.keys.Exists(k=>k.focal==72),
                "已有机位重排横移保留其他镜头键");
            app.Seek(first.start);Vector3 camera=app.Stage.FilmCamera.transform.position;
            app.Seek(first.impact);Check(Vector3.Distance(camera,app.Stage.FilmCamera.transform.position)>.1f,"镜头随交锋取景移动");
            app.Seek(first.recover+8);
            var approaching=app.Project.actors[1];
            // 用视口写走位的同一操作，把反击者移到近身动作伸手可达的位置。
            typeof(DirectorWorkbench).GetMethod("WriteMove",BindingFlags.Instance|BindingFlags.NonPublic)
                .Invoke(GetComponent<DirectorWorkbench>(),new object[]{approaching,new Vector3(.83f,0,0),false});
            second=app.MakeCombat(approaching,app.Project.actors[0],first.recover+9,false);
            app.PrepareCombatMoves("counter",m=>app.AddCombat(second,true,m));
        }catch(Exception e){Fail(e);yield break;}
        while(app.ImportingBvh)yield return null;
        try{
            Check(app.Project.combatCues.Count==2 && first.attacker==second.defender,"交换攻守后独立反击");
            app.Seek(second.recover);
            Check(app.Stage.TryGetCombat(second.id,out var counter)&&counter.kind=="Hit","反击一方也能实际命中");
            app.Seek(first.recover);
            var b=app.Project.actors[1];
            StagePlayback.Route(b,first.launch,out var pos,out var yaw);
            app.Edit("让对手在发射后避开",()=>{
                b.path.Add(new MoveKey{frame=first.launch,position=pos,yaw=yaw});
                b.path.Add(new MoveKey{frame=first.launch+1,position=pos+Vector3.forward*2.3f,yaw=yaw});
            });
            app.Seek(first.recover);
            Check(app.Stage.TryGetCombat(first.id,out var missed)&&missed.kind!="Hit"&&missed.kind!="Block"&&missed.reactionWeight==0,
                "目标在发射后移开，取消受击");
            app.Undo();app.Seek(first.recover);
            Check(app.Stage.TryGetCombat(first.id,out var restored)&&restored.kind=="Hit","撤销走位恢复原命中");
            string project=Path.Combine(folder,"从零编排.director");app.SavePath(project);
            app.OpenPath(project);app.Seek(first.recover);
            Check(app.Project.combatCues.Count==2&&app.Stage.TryGetCombat(first.id,out var reopened)&&reopened.kind=="Hit","源工程复开保留攻守与命中");
            app.SavePackagePath(Path.Combine(folder,"从零编排.directorpack"));
        }catch(Exception e){Fail(e);yield break;}
        while(app.Packaging)yield return null;
        try{
            Check(File.Exists(Path.Combine(folder,"从零编排.directorpack")),"单文件作品包可交付");
            CheckRecipe();
            Application.Quit(0);
        }
        catch(Exception e){Fail(e);}
    }

    void CheckRecipe()
    {
        var source=app.Project.combatCues[0];
        app.StyleCombat(source,"storm");
        app.Edit("导演微调技能",()=>{source.effects.palette="E9A356";source.effects.span=1.14f;source.aimOffset+=Vector3.up*.075f;});
        var file=Path.Combine(folder,"自调金霆.directorskill");
        app.ExportCombatRecipe(source,file);

        app.NewProject();
        Check(app.Project.actors.Count==0&&app.Project.combatCues.Count==0,"第二个空工程开始");
        var catalog=FilmCastPreset.Installed();
        Place(null,Array.Find(catalog,x=>x.name=="Einar").Load());
        Place(null,Array.Find(catalog,x=>x.name=="Sintel").Load());
        var a=app.Project.actors[1];var b=app.Project.actors[0];
        app.Edit("换舞台、帧率和交锋轴线",()=>{
            app.Project.stage.set="Harbor";app.Project.fps=30;
            a.position=new Vector3(3.2f,0,-1);b.position=new Vector3(3.2f,0,1);
        });
        var cue=app.ImportCombatRecipe(file,a,b,17,true,true);
        Check(cue!=null&&cue.attacker==a.id&&cue.defender==b.id&&cue.id!=source.id,"换两名演员和场景使用同一技能");
        Check(cue.effects.palette=="E9A356"&&Mathf.Abs(cue.effects.span-1.14f)<.001f&&cue.sourceClip==source.sourceClip&&
            cue.reactionClip==source.reactionClip,"用户调过的色板、主形与双方动捕随技能携带");
        Check(cue.launch==17+Mathf.RoundToInt((source.launch-source.start)*30f/24)&&app.Project.shots.Count==1&&
            app.Project.shots[0].start==17&&app.Project.shots[0].keys.Count==2,"换成30fps后重定时并带入相对双人机位");
        app.Seek(cue.recover);
        Check(app.Stage.TryGetCombat(cue.id,out var state)&&state.resolved,"新站位重新计算实际结果");
        var look=app.Stage.FilmCamera.transform.position;
        app.PlayCombat(cue,true);app.Seek(cue.recover);
        var render=app.CombatRehearsalImage(512,288);
        Check(render!=null&&render.IsCreated()&&app.Stage.FilmCamera.transform.position==look&&cue.effects.impact,
            "原速全身素排独立取景，保持工程内效果和摄影机");
        app.EndCombatRehearsal();
        app.Undo();
        Check(app.Project.combatCues.Count==0&&app.Project.shots.Count==0&&app.Project.importedMotions.Count==0,
            "跨工程套用只需一次撤销，源演员和场景保留");
        app.Redo();app.SavePath(Path.Combine(folder,"换场换角复用.director"));
        CheckSequence();
    }

    void CheckSequence()
    {
        var source=app.Project.combatCues.Single();
        var motions=new[]{source.sourceClip,source.reactionClip}.Select(id=>MotionBvhMedia.Settings(app.Project,id)).ToArray();
        var raw=MotionBvhMedia.Get(source.sourceClip);
        var sourceView=new MotionSourceView(raw,1,raw.FrameCount-1);
        var startPose=sourceView.joints.ToArray();
        sourceView.Toggle(10);sourceView.Tick(10+Math.Min(9,raw.FrameCount-2)*raw.FrameTime+.000001);
        Check(sourceView.Frame>1&&sourceView.bounds.size.y>0&&startPose.Where((p,j)=>Vector3.Distance(p,sourceView.joints[j])>.001f).Any(),
            "素材库原动捕按采样时钟推进全身，保留不同关节的运动");
        var previousShot=JsonUtility.ToJson(app.Project.shots[0]);
        app.Seek(source.recover);
        int contact=app.CombatAnchor(source,false);
        app.Seek(0);
        Check(app.CombatAnchor(source,false)==contact&&app.Frame==0,"从片段之前查询接触落点，光标恢复");
        var second=app.AppendCombat(source,true,false,2,"practical",true,motions);
        var third=app.AppendCombat(second,false,true,-3,"storm",true,motions);
        Check(second.attacker==source.defender&&second.start==contact+2&&third.attacker==second.attacker&&
            third.start==second.recover-3&&third.projectile,"反向接演与同人续演均按选定落点和提前量写入");
        Check(JsonUtility.ToJson(app.Project.shots[0])==previousShot,"连排保留导演已有镜头");
        app.Undo();Check(app.Project.combatCues.Count==2,"单次撤销只移除第三段");
        app.Redo();
        source=app.Project.combatCues[0];third=app.Project.combatCues[2];
        Place("Knight");
        var other=app.MakeCombat(app.Project.actors[0],app.Project.actors[2],source.start+1,false);
        app.AddCombat(other,false,motions);
        var pair=app.CombatPair(source);
        Check(pair.Length==3&&pair[0]==source&&pair[2]==third,"回看选定的两人，另一组的片段保留在工程");
        app.PlayCombatRange(pair,true);
        Check(app.Playing&&app.Frame==source.start,"整段素排从最早起势开始");
        app.Seek(third.launch);
        var film=app.Stage.FilmCamera.transform.localToWorldMatrix;
        var buffers=new[]{0,45,180}.Select(angle=>{
            app.SetRehearsalAngle(angle);
            var rt=app.CombatRehearsalImage(640,360);var previous=RenderTexture.active;
            var image=new Texture2D(rt.width,rt.height,TextureFormat.RGB24,false);
            try{
                RenderTexture.active=rt;image.ReadPixels(new Rect(0,0,rt.width,rt.height),0,0);image.Apply();
                var bytes=image.EncodeToPNG();File.WriteAllBytes(Path.Combine(folder,"连排素排-"+angle+".png"),bytes);
                return bytes;
            }finally{RenderTexture.active=previous;Destroy(image);}
        }).ToArray();
        Check(!buffers[0].SequenceEqual(buffers[1])&&!buffers[1].SequenceEqual(buffers[2])&&
            app.Frame==third.launch&&!app.Playing&&film==app.Stage.FilmCamera.transform.localToWorldMatrix,
            "同一帧侧面、斜面与反面的实际像素不同，拍摄机位不动");
        app.EndCombatRehearsal();
        string file=Path.Combine(folder,"双人连排.director");app.SavePath(file);app.OpenPath(file);
        Check(app.CombatPair(app.Project.combatCues[0]).Length==3&&app.Project.combatCues.Count==4&&
            previousShot==JsonUtility.ToJson(app.Project.shots[0]),"复开源工程保留两组演员的各段与自定镜头");
        source=app.Project.combatCues[0];
        app.Seek(source.start);
        Check(app.Stage.MeasureActorBounds(source.attacker,out var a)&&a.size.y>0,"在这帧测量发起演员全身");
        Check(app.Stage.MeasureActorBounds(source.defender,out var b)&&b.size.y>0,"在这帧测量对手全身");
        app.Seek(source.recover);
        var shot=app.AddCombatCamera(source);
        Check(app.Frame==source.recover&&Vector3.Distance(shot.keys.First(k=>k.frame==source.start).aim,(a.center+b.center)*.5f)<.001f,
            "横移起点瞄准取景帧的实际蒙皮中心，光标留在导演选择的收势帧");
    }
    void Fail(Exception e){Debug.LogException(e);Application.Quit(2);}
}
