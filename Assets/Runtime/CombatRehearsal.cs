using System;
using System.Linq;
using UnityEngine;

public sealed partial class SetDesigner
{
    internal GameObject CombatEffectObject=>combatEffects==null?null:combatEffects.gameObject;
}

public sealed partial class DirectorWorkbench
{
    void DrawCombatRehearsal()
    {
        if(!m_App.InCombatRehearsal||Event.current.type!=EventType.Repaint)return;
        var picture=m_App.CombatRehearsalImage(Mathf.RoundToInt(m_Film.width),Mathf.RoundToInt(m_Film.height));
        GUI.DrawTexture(m_Film,picture,ScaleMode.ScaleToFit,false);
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
    int combatPlayEnd=-1,rehearsalLastFrame=-1,rehearsalRevision=-1;
    internal bool InCombatRehearsal=>rehearsalCamera!=null && Project==rehearsalDocument && Project.combatCues.Contains(rehearsalCue);

    internal void PlayCombat(CombatCue cue,bool fullBody)
    {
        EndCombatRehearsal();
        if(fullBody){
            var a=Project.actors.Find(x=>x.id==cue.attacker);var b=Project.actors.Find(x=>x.id==cue.defender);
            if(a==null||b==null)return;
            Bounds bounds=default;bool found=false;
            var frames=a.path.Concat(b.path).Select(k=>k.frame).Where(f=>f>=cue.start&&f<=cue.recover)
                .Concat(new[]{cue.start,cue.launch,cue.impact,cue.recover}).Distinct().OrderBy(f=>f);
            foreach(var frame in frames){
                Seek(frame);
                foreach(var actor in new[]{a,b}){
                    if(!Stage.MeasureActorBounds(actor.id,out var body))continue;
                    if(!found){bounds=body;found=true;}else bounds.Encapsulate(body);
                }
            }
            if(!found){Status="两名演员的蒙皮仍在加载。";return;}
            Seek(cue.start);
            var basis=CombatFrame(a,b);
            var side=basis.MultiplyVector(Vector3.right).normalized;
            if(Vector3.Dot(Stage.FilmCamera.transform.position-bounds.center,side)<0)side=-side;
            var toward=(-side-Vector3.up*.08f).normalized;
            var orientation=Quaternion.LookRotation(toward);
            var e=bounds.extents;
            float Extent(Vector3 v)=>Mathf.Abs(v.x)*e.x+Mathf.Abs(v.y)*e.y+Mathf.Abs(v.z)*e.z;
            // 34 度垂直视场；两人全程在框内，四周留出 12% 看鞋底和手臂轮廓。
            float distance=Extent(toward)+1.12f*Mathf.Max(Extent(orientation*Vector3.up),Extent(orientation*Vector3.right)/Project.Aspect)/Mathf.Tan(17*Mathf.Deg2Rad);
            rehearsalCamera=new GameObject("全身素排机位",typeof(Camera)).GetComponent<Camera>();
            rehearsalCamera.gameObject.hideFlags=HideFlags.HideAndDontSave;rehearsalCamera.CopyFrom(Stage.FilmCamera);
            rehearsalCamera.enabled=false;rehearsalCamera.usePhysicalProperties=false;rehearsalCamera.fieldOfView=34;
            rehearsalCamera.rect=new Rect(0,0,1,1);rehearsalCamera.aspect=Project.Aspect;
            rehearsalCamera.transform.SetPositionAndRotation(bounds.center-toward*distance,orientation);
            rehearsalDocument=Project;rehearsalCue=cue;rehearsalLastFrame=-1;rehearsalRevision=-1;
        }
        Seek(cue.start);TogglePlay();combatPlayEnd=cue.recover;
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
