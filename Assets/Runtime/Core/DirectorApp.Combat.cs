using System;
using System.Linq;
using UnityEngine;

public sealed partial class DirectorApp
{
    // 两位演员、角色动作及事件参数都存入普通工程。调走位或换动作后，重新按现场判断交锋结果。
    internal CombatCue MakeCombat(CastActor attacker,CastActor defender,int frame,bool projectile,bool useActorPerformance=false)
    {
        int fps=Project.fps;
        int launch=frame+Math.Max(2,Mathf.RoundToInt(.45f*fps));
        int impact=launch+Math.Max(2,Mathf.RoundToInt((projectile?.55f:.23f)*fps));
        StagePlayback.Route(attacker,frame,out var a,out _);
        StagePlayback.Route(defender,frame,out var b,out _);
        return new CombatCue{id=DirectorProject.Id(),attacker=attacker.id,defender=defender.id,
            start=frame,launch=launch,impact=impact,recover=impact+Math.Max(3,Mathf.RoundToInt(.55f*fps)),
            useActorPerformance=useActorPerformance,projectile=projectile,reach=projectile?Mathf.Max(2.5f,Vector3.Distance(a,b)+.8f):0};
    }

    internal void AddCombat(CombatCue cue,bool facePartner,ProjectMotion[] motions,FilmShot camera=null,
        Vector3 aimCorrection=default,bool assignPair=true,ConceptBoard reference=null)
    {
        var a=Project.actors.Find(actor=>actor.id==cue.attacker);
        var b=Project.actors.Find(actor=>actor.id==cue.defender);
        if(a==null||b==null||a==b){Status="先放入两位不同演员。";return;}
        if(cue.recover>=86400){Status="交锋结束帧超出作品长度。";return;}
        StagePlayback.Route(a,cue.start,out var first,out _);
        StagePlayback.Route(b,cue.start,out var second,out _);
        Edit("排入双人战斗",()=>{
            foreach(var m in motions)if(MotionBvhMedia.Settings(Project,m.asset)==null)
                Project.importedMotions.Add(JsonUtility.FromJson<ProjectMotion>(JsonUtility.ToJson(m)));
            if(!cue.useActorPerformance && assignPair && motions.Length==2){
                CombatMotionLibrary.SetClip(cue,true,motions[0].asset,!cue.projectile);
                CombatMotionLibrary.SetClip(cue,false,motions[1].asset,!cue.projectile);
            }
            var dir=Vector3.ProjectOnPlane(second-first,Vector3.up);
            if(facePartner && !cue.useActorPerformance && dir.sqrMagnitude>.0001f){
                float yaw=Mathf.Atan2(dir.x,dir.z)*Mathf.Rad2Deg;
                void Face(CastActor actor,Vector3 pos,float angle){
                    var k=actor.path.Find(key=>key.frame==cue.start);
                    if(k==null){k=new MoveKey{frame=cue.start,position=pos};actor.path.Add(k);}
                    k.yaw=angle;
                }
                Face(a,first,yaw);Face(b,second,yaw+180);
            }
            Project.combatCues.Add(cue);Project.duration=Math.Max(Project.duration,cue.PerformanceEnd(Project.fps)+1);
            if (reference != null) Project.boards.Add(reference);
            if(Stage.TryAimCombat(Project,cue,out var offset))cue.aimOffset=offset+aimCorrection;
            else if(!assignPair)throw new InvalidOperationException("请先映射本次交锋使用的手和目标骨骼。");
            if(camera!=null)Project.shots.Add(camera);
        });
    }

    internal FilmShot AddCombatCamera(CombatCue cue)
    {
        var a=Project.actors.Find(v=>v.id==cue.attacker);
        var b=Project.actors.Find(v=>v.id==cue.defender);
        if(a==null||b==null){Status="这段交锋缺少演员。";return null;}
        var existing=Project.shots.Find(s=>s.start==cue.start);
        int nextCut=Project.shots.Where(s=>s.start>cue.start).Select(s=>s.start).DefaultIfEmpty(cue.impact+1).Min();
        int end=Math.Min(cue.impact,nextCut-1);
        if(end<=cue.start){Status="起势后紧接一个切点；将切点后移一帧以上可拍横移。";return null;}
        // 在机位的两个键上量实际蒙皮。演员站上台阶或动作压低重心时，摄影机跟随画面里的身体。
        int originalFrame=Frame;
        Bounds a0,b0,a1,b1;
        Vector3 cameraPosition;
        try{
            Seek(cue.start);
            cameraPosition=Stage.FilmCamera.transform.position;
            if(!Stage.MeasureActorBounds(a.id,out a0)||!Stage.MeasureActorBounds(b.id,out b0)){
                Status="等两名演员的模型就位后再拍横移。";return null;
            }
            Seek(end);
            if(!Stage.MeasureActorBounds(a.id,out a1)||!Stage.MeasureActorBounds(b.id,out b1)){
                Status="等两名演员的模型就位后再拍横移。";return null;
            }
        }finally{Seek(originalFrame);}
        float height=Mathf.Max(a0.size.y,b0.size.y);
        Vector3 along=Vector3.ProjectOnPlane(b0.center-a0.center,Vector3.up);
        if(along.sqrMagnitude<.0001f)along=Vector3.right;
        along.Normalize();
        var side=Vector3.Cross(along,Vector3.up);
        Vector3 center=(a0.center+b0.center)*.5f;
        if(Vector3.Dot(cameraPosition-center,side)<0)side=-side;
        var twoBodies=a0;twoBodies.Encapsulate(b0);
        float bodyWidth=Vector3.Dot(twoBodies.size,new Vector3(Mathf.Abs(along.x),0,Mathf.Abs(along.z)));
        float width=Mathf.Max(twoBodies.size.y*Project.Aspect,bodyWidth)*1.15f;
        float distance=width*40/Stage.FilmCamera.sensorSize.x;
        var p0=center+side*distance-along*(.22f*distance)+Vector3.up*(height*.12f);
        var aim=Vector3.Lerp(a1.center,b1.center,.58f)+Vector3.up*(height*.04f);
        var p1=aim+side*(.88f*distance)+along*(.18f*distance);
        var shot=existing??new FilmShot{id=DirectorProject.Id(),name=a.name+" 与 "+b.name+" · 横移",start=cue.start};
        var first=new CameraKey{frame=cue.start,position=p0,aim=center,focal=40,focus=Vector3.Distance(p0,center),
            aperture=8,bezierMove=true,outHandle=along*(.18f*distance)};
        var last=new CameraKey{frame=end,position=p1,aim=aim,focal=40,focus=Vector3.Distance(p1,aim),
            aperture=6.3f,inHandle=-along*(.18f*distance)};
        // 已跟拍的镜头按各帧的真实目标位置换算偏移，保留镜头的其他键及其跟拍对象。
        if(!string.IsNullOrEmpty(shot.target)){
            int prior=Frame;
            foreach(var key in new[]{first,last}){
                Seek(key.frame);
                if(Stage.TryCameraTarget(shot.target,out var tracked))key.targetOffset=key.aim-tracked;
            }
            Seek(prior);
        }
        Edit("写入交锋横移镜头",()=>{
            if(existing==null)Project.shots.Add(shot);
            shot.keys.RemoveAll(k=>k.frame==first.frame||k.frame==last.frame);
            shot.keys.Add(first);shot.keys.Add(last);
            shot.keys.Sort((left,right)=>left.frame.CompareTo(right.frame));
        });
        return shot;
    }
}

