using System.Linq;
using UnityEngine;

public sealed partial class DirectorWorkbench
{
    void CameraPathTools(DirectorDeskColumn c,FilmShot shot,CameraKey left)
    {
        var right=shot.keys.Where(k=>k.frame>left.frame).OrderBy(k=>k.frame).FirstOrDefault();
        if(right==null)return;
        if(B(c.Row(29),left.bezierMove?"空间路径 · 贝塞尔":"空间路径 · 直线",left.bezierMove))
            Commit("修改空间运镜曲线",()=>{
                if(!left.bezierMove && left.outHandle==Vector3.zero && right.inHandle==Vector3.zero)
                {
                    left.outHandle=(right.position-left.position)/3f;
                    right.inHandle=-left.outHandle;
                }
                left.bezierMove=!left.bezierMove;
            });
        if(!left.bezierMove)return;
        Vector(c,"camOut","出控制点 · 相对本机位 / 米",left.outHandle);
        Vector(c,"camIn","入控制点 · 相对下一机位 / 米",right.inHandle);
        Apply(c,"应用空间控制点",()=>{left.outHandle=ReadVector("camOut",left.outHandle);right.inHandle=ReadVector("camIn",right.inHandle);});
    }

    void FrameProp(StageProp prop,bool withLamps=false)
    {
        if(!m_App.PropBounds(prop.id,out var bounds))return;
        FrameBounds(bounds,prop.name,true,withLamps?prop:null);
    }

    void FrameActor(CastActor a,bool selectShot=false)
    {
        if(a!=null && m_App.Stage.MeasureActorBounds(a.id,out var bounds))FrameBounds(bounds,a.name,selectShot,null,a.id);
    }

    void FrameBounds(Bounds b,string title,bool selectShot,StageProp litSubject,string actorTarget="")
    {
        if(Cam==null)return;
        var shot=LiveShot();var fresh=shot==null;
        var view=Cam.transform.forward;
        var right=Cam.transform.right;var up=Cam.transform.up;
        // 新演员的首个镜头面向演员，已有镜头仍按导演选过的方向取景。
        if(fresh&&!string.IsNullOrEmpty(actorTarget)&&m_App.Stage.GetActorFacing(actorTarget,out var facing,out _)){
            facing=Vector3.ProjectOnPlane(facing,Vector3.up).normalized;
            if(facing.sqrMagnitude>.01f){
                view=-(Quaternion.AngleAxis(20,Vector3.up)*facing+Vector3.up*.09f).normalized;
                var basis=Quaternion.LookRotation(view,Vector3.up);
                right=basis*Vector3.right;up=basis*Vector3.up;
            }
        }
        float SizeAlong(Vector3 v)=>Mathf.Abs(v.x)*b.size.x+Mathf.Abs(v.y)*b.size.y+Mathf.Abs(v.z)*b.size.z;
        float h=Mathf.Min(Cam.sensorSize.y,Cam.sensorSize.x/P.Aspect);
        float f=Mathf.Max(35,Cam.focalLength);
        float dist=Mathf.Max(SizeAlong(up)*f/h,SizeAlong(right)*f/(h*P.Aspect))*1.20f+SizeAlong(view)*.5f;
        if(fresh)shot=new FilmShot{id=DirectorProject.Id(),name=title,start=Frame,target=actorTarget};
        var old=shot.keys.Find(k=>k.frame==Frame);
        Commit(litSubject!=null?"按模型尺寸取景并布置三盏灯":"按主体外形取景",()=>{
            if(fresh)P.shots.Add(shot);
            var k=old??new CameraKey{frame=Frame};
            k.aim=b.center;k.position=b.center-view*dist;k.focal=f;k.focus=dist;k.aperture=5.6f;
            if(m_App.Stage.TryCameraTarget(shot.target,out var tracked))k.targetOffset=b.center-tracked;
            if(old==null)shot.keys.Add(k);
            if(litSubject!=null)PropStudioLights.Place(P,litSubject,b,view);
        });
        if(selectShot){Select(View.Shot,shot.id);m_CamKey=shot.keys.FindIndex(k=>k.frame==Frame);}
    }

    void AddOrbit()
    {
        var camera=Cam;if(camera==null)return;
        var gaze=camera.transform.forward;
        float focus=Mathf.Max(.25f,camera.focusDistance);
        var center=camera.transform.position+gaze*focus;
        var offset=camera.transform.position-center;
        if(Vector3.ProjectOnPlane(offset,Vector3.up).sqrMagnitude<.01f){Remember("请先从侧面朝向主体取景。");return;}
        int start=P.shots.Count==0?0:P.duration;
        var take=new FilmShot{id=DirectorProject.Id(),start=start,name="环绕焦点"};
        // 将圆分成四段三次贝塞尔。相邻段共享切线，任意机位仍可在时间线上独立改。
        float k=4f/3f*Mathf.Tan(Mathf.PI/8f);
        for(int i=0;i<=4;i++)
        {
            Vector3 radius=Quaternion.AngleAxis(i*90,Vector3.up)*offset;
            Vector3 tangent=Vector3.Cross(Vector3.up,radius)*k;
            take.keys.Add(new CameraKey{frame=start+i*P.fps,position=center+radius,aim=center,
                focal=camera.focalLength,focus=focus,aperture=camera.aperture,ease=false,
                bezierMove=i<4,inHandle=-tangent,outHandle=tangent});
        }
        Commit("新增环绕机位",()=>{P.shots.Add(take);P.duration=take.keys[4].frame+1;});
        Select(View.Shot,take.id);m_LeftTab="分镜";m_CamKey=0;m_App.Seek(start);
    }
}
