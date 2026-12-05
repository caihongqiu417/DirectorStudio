using System;
using System.Linq;
using UnityEngine;

public sealed partial class SetDesigner
{
    internal GameObject CombatEffectObject=>combatEffects==null?null:combatEffects.gameObject;
}

public sealed partial class DirectorWorkbench
{
    bool rehearsalOrbit;
    void DrawCombatRehearsal()
    {
        if(!m_App.InCombatRehearsal){rehearsalOrbit=false;return;}
        if(Event.current.type==EventType.Repaint){
            var picture=m_App.CombatRehearsalImage(Mathf.RoundToInt(m_Film.width),Mathf.RoundToInt(m_Film.height));
            GUI.DrawTexture(m_Film,picture,ScaleMode.ScaleToFit,false);
        }
        int angle=m_App.RehearsalAngle;
        var row=new Rect(m_Film.x+8,m_Film.y+8,Mathf.Min(320,m_Film.width-16),26);
        if(B(Part(row,0,4),"左转 45°"))m_App.SetRehearsalAngle(angle-45);
        if(B(Part(row,1,4),"反面 180°"))m_App.SetRehearsalAngle(angle+180);
        if(B(Part(row,2,4),"右转 45°"))m_App.SetRehearsalAngle(angle+45);
        if(B(Part(row,3,4),"全身归位",tip:"右键拖动可环绕、俯看。滚轮可推近检查接触。"))m_App.ResetRehearsalView();
        var ev=Event.current;
        if(!GUI.enabled)return;
        if(ev.type==EventType.MouseDown&&ev.button==1&&m_Film.Contains(ev.mousePosition)){rehearsalOrbit=true;ev.Use();}
        else if(rehearsalOrbit&&ev.type==EventType.MouseDrag&&ev.button==1){
            m_App.OrbitRehearsal(ev.delta.x*.45f,-ev.delta.y*.35f,0);ev.Use();
        }
        else if(rehearsalOrbit&&ev.type==EventType.MouseUp&&ev.button==1){rehearsalOrbit=false;ev.Use();}
        else if(ev.type==EventType.ScrollWheel&&m_Film.Contains(ev.mousePosition)){
            m_App.OrbitRehearsal(0,0,ev.delta.y);ev.Use();
        }
    }
}

/* 全身素排使用独立取景器。临时隐藏技能的时间只覆盖这台相机的 Render 调用，
   作者镜头、骨骼视线目标、工程内的效果开关和导出摄影机均维持原有数据。 */
public sealed partial class DirectorApp
{
    Camera rehearsalCamera;
    RenderTexture rehearsalImage;
    DirectorProject rehearsalDocument;
    CombatCue rehearsalCue;
    int rehearsalEnd;
    Bounds rehearsalBounds;
    Vector3 rehearsalSide;
    float rehearsalYaw,rehearsalPitch,rehearsalZoom;
    internal int RehearsalAngle=>Mathf.RoundToInt(rehearsalYaw)%360;
    int combatPlayEnd=-1,rehearsalLastFrame=-1,rehearsalRevision=-1;
    internal bool InCombatRehearsal=>rehearsalCamera!=null && Project==rehearsalDocument && Project.combatCues.Contains(rehearsalCue);

    internal void PlayCombat(CombatCue cue,bool fullBody)=>PlayCombatRange(new[]{cue},fullBody);

    internal void PlayCombatRange(CombatCue[] cues,bool fullBody)
    {
        if(cues.Length==0)return;
        EndCombatRehearsal();
        var cue=cues.OrderBy(q=>q.start).First();
        int end=Math.Min(Project.duration-1,cues.Max(q=>q.PerformanceEnd(Project.fps)));
        if(fullBody){
            var a=Project.actors.Find(x=>x.id==cue.attacker);var b=Project.actors.Find(x=>x.id==cue.defender);
            if(a==null||b==null)return;
            int prior=Frame;
            Bounds bounds=default;bool found=false;
            var frames=a.path.Concat(b.path).Select(k=>k.frame).Where(f=>f>=cue.start&&f<=end)
                .Concat(cues.SelectMany(q=>new[]{q.start,q.launch,q.impact,q.recover,Math.Min(end,q.PerformanceEnd(Project.fps))})).Distinct().OrderBy(f=>f);
            foreach(var frame in frames){
                Seek(frame);
                foreach(var actor in new[]{a,b}){
                    if(!Stage.MeasureActorBounds(actor.id,out var body))continue;
                    if(!found){bounds=body;found=true;}else bounds.Encapsulate(body);
                }
            }
            if(!found){Seek(prior);Status="两名演员的蒙皮仍在加载。";return;}
            Seek(cue.start);
            var basis=CombatFrame(a,b);
            var side=basis.MultiplyVector(Vector3.right).normalized;
            if(Vector3.Dot(Stage.FilmCamera.transform.position-bounds.center,side)<0)side=-side;
            rehearsalCamera=new GameObject("全身素排机位",typeof(Camera)).GetComponent<Camera>();
            rehearsalCamera.gameObject.hideFlags=HideFlags.HideAndDontSave;rehearsalCamera.CopyFrom(Stage.FilmCamera);
            rehearsalCamera.enabled=false;rehearsalCamera.usePhysicalProperties=false;rehearsalCamera.fieldOfView=34;
            rehearsalCamera.rect=new Rect(0,0,1,1);rehearsalCamera.aspect=Project.Aspect;
            rehearsalDocument=Project;rehearsalCue=cue;rehearsalEnd=end;rehearsalLastFrame=-1;rehearsalRevision=-1;
            rehearsalBounds=bounds;rehearsalSide=side;ResetRehearsalView();
        }
        Seek(cue.start);TogglePlay();combatPlayEnd=end;
    }

    // 绕两人排演范围的中心换角度。只更新取景器，停在同一帧时也能检查肢体之间的遮挡。
    internal void ResetRehearsalView()
    {
        rehearsalYaw=0;rehearsalPitch=4.6f;rehearsalZoom=1;OrbitRehearsal(0,0,0);
    }
    internal void SetRehearsalAngle(int degrees)=>OrbitRehearsal(degrees-rehearsalYaw,0,0);
    internal void OrbitRehearsal(float yawDelta,float pitchDelta,float wheel)
    {
        if(!InCombatRehearsal)return;
        rehearsalYaw=Mathf.Repeat(rehearsalYaw+yawDelta,360);
        rehearsalPitch=Mathf.Clamp(rehearsalPitch+pitchDelta,-75,85);
        rehearsalZoom=Mathf.Clamp(rehearsalZoom*Mathf.Exp(.10f*wheel),.22f,3);
        var side=Quaternion.AngleAxis(rehearsalYaw,Vector3.up)*rehearsalSide;
        float pitch=rehearsalPitch*Mathf.Deg2Rad;
        var toward=-side*Mathf.Cos(pitch)-Vector3.up*Mathf.Sin(pitch);
        var orientation=Quaternion.LookRotation(toward);
        var e=rehearsalBounds.extents;
        float Extent(Vector3 v)=>Mathf.Abs(v.x)*e.x+Mathf.Abs(v.y)*e.y+Mathf.Abs(v.z)*e.z;
        // 以四个时点和走位键上的蒙皮范围取景。34 度垂直视场，预留 12% 看手脚轮廓。
        float distance=Extent(toward)+1.12f*Mathf.Max(Extent(orientation*Vector3.up),Extent(orientation*Vector3.right)/Project.Aspect)/Mathf.Tan(17*Mathf.Deg2Rad);
        rehearsalCamera.transform.SetPositionAndRotation(rehearsalBounds.center-toward*distance*rehearsalZoom,orientation);
        rehearsalLastFrame=-1;
    }

    internal RenderTexture CombatRehearsalImage(int width,int height)
    {
        if(!InCombatRehearsal)return null;
        width=Math.Max(1,width);height=Math.Max(1,height);
        if(rehearsalImage==null||rehearsalImage.width!=width||rehearsalImage.height!=height){
            if(rehearsalImage!=null){rehearsalCamera.targetTexture=null;RenderTexture.ReleaseTemporary(rehearsalImage);}
            rehearsalImage=RenderTexture.GetTemporary(width,height,24,RenderTextureFormat.ARGB32,RenderTextureReadWrite.sRGB);
            rehearsalCamera.targetTexture=rehearsalImage;rehearsalLastFrame=-1;
        }
        if(rehearsalLastFrame!=Frame||rehearsalRevision!=Revision){
            var fx=scenery.CombatEffectObject;
            bool visible=fx!=null&&fx.activeSelf;
            try{if(visible)fx.SetActive(false);rehearsalCamera.Render();}
            finally{if(visible)fx.SetActive(true);}
            rehearsalLastFrame=Frame;rehearsalRevision=Revision;
        }
        return rehearsalImage;
    }

    internal void EndCombatRehearsal()
    {
        if(rehearsalCamera!=null){rehearsalCamera.targetTexture=null;Destroy(rehearsalCamera.gameObject);rehearsalCamera=null;}
        if(rehearsalImage!=null){RenderTexture.ReleaseTemporary(rehearsalImage);rehearsalImage=null;}
        rehearsalDocument=null;rehearsalCue=null;combatPlayEnd=-1;
    }
}
