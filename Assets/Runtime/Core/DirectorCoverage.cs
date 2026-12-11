using System;
using System.Collections.Generic;
using System.Linq;
using UnityEngine;

public sealed partial class DirectorApp
{
    internal bool FacePartners(CastActor first,CastActor second)
    {
        StagePlayback.Route(first,0,out var a,out _);StagePlayback.Route(second,0,out var b,out _);
        var line=Vector3.ProjectOnPlane(b-a,Vector3.up);
        if(line.sqrMagnitude<.01f){Status="请把两位演员的开场位置摆开。";return false;}
        float angle=Mathf.Atan2(line.x,line.z)*Mathf.Rad2Deg;
        void Turn(CastActor actor,float yaw){
            actor.yaw=Mathf.DeltaAngle(0,yaw);
            var opening=actor.path.Find(k=>k.frame==0);
            if(opening!=null)opening.yaw=actor.yaw;
        }
        Edit("开场让两位演员相向",()=>{Turn(first,angle);Turn(second,angle+180);});
        return true;
    }

    // 在开切点采样两位演员，生成的是普通镜头和机位关键帧。撤销时三镜一起移除。
    internal FilmShot BlockConversation(CastActor first,CastActor second,bool reverseSide,int seconds)
    {
        if(first==null||second==null||first==second)return null;
        if(Exporting||Tracing){Status="请等当前导出或校样完成。";return null;}
        StopPlayback();
        int start=Project.shots.Count==0?0:Project.duration;
        int span=Mathf.Max(1,seconds)*Project.fps;
        var camera=Stage.FilmCamera;
        Vector3 cameraBefore=camera.transform.position,sideReference=Vector3.zero;
        float gate=Mathf.Min(camera.sensorSize.y,camera.sensorSize.x/Project.Aspect);
        var shots=new List<FilmShot>(3);
        try{
            for(int index=0;index<3;index++){
                int cut=start+index*span;
                EvaluateScene(Project,cut);
                var shot=ConversationCamera(first,second,index,cut,gate,cameraBefore,reverseSide,ref sideReference);
                shots.Add(shot);
            }
        }catch(Exception e){Status=e.Message;return null;}
        finally{EvaluateScene(Project,Frame);}
        Edit("排双人正反打",()=>{Project.shots.AddRange(shots);Project.duration=Math.Max(Project.duration,start+3*span);});
        return shots[0];
    }

    // 调用者先评估切点处的两个演员，双人镜和正反打共用同一条轴线。
    FilmShot ConversationCamera(CastActor first,CastActor second,int index,int cut,float gate,
        Vector3 cameraBefore,bool reverseSide,ref Vector3 sideReference)
    {
        if(!Stage.MeasureActorBounds(first.id,out var left)||!Stage.MeasureActorBounds(second.id,out var right))
            throw new InvalidOperationException("两位演员都需要有可见的网格。");
        var line=Vector3.ProjectOnPlane(right.center-left.center,Vector3.up);
        if(line.sqrMagnitude<.01f)throw new InvalidOperationException("请先把两位演员摆在不同位置，再排正反打。");
        line.Normalize();
        var side=Vector3.Cross(line,Vector3.up).normalized;
        var center=(left.center+right.center)*.5f;
        if(sideReference==Vector3.zero){
            if(Vector3.Dot(side,cameraBefore-center)<0)side=-side;
            sideReference=reverseSide?-side:side;
        }
        if(Vector3.Dot(side,sideReference)<0)side=-side;
        var actor=index==1?first:second;
        Bounds subject=index==1?left:right;
        Vector3 aim,eye=Vector3.zero,direction;float focal,dist;
        var shot=new FilmShot{id=DirectorProject.Id(),start=cut};
        if(index==0){
            var both=left;both.Encapsulate(right);
            aim=both.center;focal=38;direction=(side+Vector3.up*.045f).normalized;
            float width=Mathf.Abs(line.x)*both.size.x+Mathf.Abs(line.z)*both.size.z;
            float depth=Mathf.Abs(side.x)*both.size.x+Mathf.Abs(side.z)*both.size.z;
            dist=1.22f*Mathf.Max(both.size.y,width/Project.Aspect)*focal/gate+depth*.5f;
            shot.name=first.name+" 与 "+second.name+" · 双人";
        }else{
            Stage.TryCameraTarget(actor.id,out eye);
            // 无头骨的模型也能从可见外形得到可改的机位；偏移跟随所选演员。
            float height=Mathf.Max(.02f,subject.size.y);
            var faceCenter=subject.center+Vector3.up*(.28f*height);
            if(eye.y>subject.min.y+.5f*height && eye.y<subject.max.y+.08f*height)faceCenter=eye;
            var towardPartner=index==1?line:-line;
            aim=faceCenter-Vector3.up*.10f*height+towardPartner*.07f*height;
            direction=(side*.78f+towardPartner*.63f+Vector3.up*.035f).normalized;
            focal=65;dist=.56f*height*focal/gate+Mathf.Max(subject.extents.x,subject.extents.z)*.4f;
            shot.name=actor.name+" · 反打";shot.target=actor.id;
        }
        shot.keys.Add(new CameraKey{frame=cut,position=aim+direction*dist,aim=aim,targetOffset=aim-eye,
            focal=focal,focus=dist,aperture=index==0?8:4.0f});
        return shot;
    }
}

public sealed partial class DirectorWorkbench
{
    bool coverageOpen,coverageOtherSide;
    string coverageFirst="",coverageSecond="";
    int coverageSeconds=2;

    void ConversationControls(DirectorDeskColumn c)
    {
        if(P.actors.Count<2)return;
        if(B(c.Row(27),"双人正反打",coverageOpen))coverageOpen=!coverageOpen;
        if(!coverageOpen)return;
        var ids=P.actors.Select(a=>a.id).ToArray();
        if(!ids.Contains(coverageFirst))coverageFirst=ids[0];
        Choose(c,"第一位演员",coverageFirst,ids,ContactActorName,id=>coverageFirst=id);
        var others=ids.Where(id=>id!=coverageFirst).ToArray();
        if(!others.Contains(coverageSecond))coverageSecond=others[0];
        Choose(c,"第二位演员",coverageSecond,others,ContactActorName,id=>coverageSecond=id);
        if(Frame==0&&B(c.Row(25),"开场让两位演员相向")){
            var actor=P.actors.Find(a=>a.id==coverageFirst);var partner=P.actors.Find(a=>a.id==coverageSecond);
            Remember(m_App.FacePartners(actor,partner)?"已写入两位演员的朝向":m_App.Status);
        }
        if(B(c.Row(25),coverageOtherSide?"机位 · 轴线另一侧":"机位 · 当前一侧",coverageOtherSide))coverageOtherSide=!coverageOtherSide;
        Choose(c,"每镜时长",coverageSeconds.ToString(),new[]{"1","2","3","4","5"},s=>s+" 秒",s=>coverageSeconds=int.Parse(s));
        if(B(c.Row(28),P.shots.Count==0?"排双人、正打、反打":"片尾追加三个镜头",false,true)){
            var shot=m_App.BlockConversation(P.actors.Find(a=>a.id==coverageFirst),P.actors.Find(a=>a.id==coverageSecond),coverageOtherSide,coverageSeconds);
            if(shot==null){Remember(m_App.Status);return;}
            Select(View.Shot,shot.id);m_CamKey=0;m_App.Seek(shot.start);coverageOpen=false;
        }
    }
}
