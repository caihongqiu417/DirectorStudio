using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using UnityEngine;
using UnityEngine.Rendering;

/* 一张监看图由同一台摄影机在同一帧拍两次。青色像素能看见道具，暖色像素有更近的表面。 */
[Serializable] internal sealed class PropVisibility
{
    public string prop,shot,status;
    public int frame,width,height,projectedPixels,visiblePixels,occludedPixels;
    public bool touchesLeft,touchesRight,touchesTop,touchesBottom,entirelyOutside;
    [NonSerialized] public Texture2D image;
    public float Percent=>projectedPixels==0?0:100f*visiblePixels/projectedPixels;
}

public sealed partial class DirectorApp
{
    static int FreeMonitorLayer()
    {
        // 第二次只拍一层。先检查所有已启用的绘制者和地形，避免把别的物体误算为道具。
        int used=0;
        foreach(var r in UnityEngine.Object.FindObjectsByType<Renderer>(FindObjectsSortMode.None))
            if(r.enabled && !r.forceRenderingOff)used|=1<<r.gameObject.layer;
        foreach(var t in Terrain.activeTerrains)used|=1<<t.gameObject.layer;
        for(int layer=31;layer>=8;layer--)if((used&(1<<layer))==0)return layer;
        throw new InvalidOperationException("片场所有自定义渲染层均已占用。");
    }

    internal PropVisibility MeasurePropVisibility(string id,int requestedFrame)
    {
        if(Tracing||Exporting)throw new InvalidOperationException("请先完成当前渲染。");
        var result=new PropVisibility{prop=id,frame=Mathf.Clamp(requestedFrame,0,Math.Max(0,Project.duration-1))};
        int previousFrame=Frame;
        var previousTarget=RenderTexture.active;
        var originalLayers=new Dictionary<GameObject,int>();
        RenderTexture full=null,alone=null,mask=null;
        GameObject cameraNode=null;
        Material comparison=null;
        Texture2D image=null;
        try{
            if(result.frame!=previousFrame)EvaluateScene(Project,result.frame);
            var target=scenery.PropTransform(id);
            if(!target)throw new InvalidOperationException("选中的道具在这个场次中不存在。");
            var lens=Stage.FilmCamera;
            var renderers=target.GetComponentsInChildren<Renderer>().Where(r=>
                (r is SkinnedMeshRenderer || r is MeshRenderer) && r.enabled && !r.forceRenderingOff &&
                (lens.cullingMask&(1<<r.gameObject.layer))!=0).ToArray();
            if(renderers.Length==0)throw new InvalidOperationException("该帧道具没有摄影机可拍的网格。");

            int layer=FreeMonitorLayer();
            float aspect=Project.Aspect;
            result.width=aspect>=1?768:Mathf.Max(1,Mathf.RoundToInt(768*aspect));
            result.height=aspect>=1?Mathf.Max(1,Mathf.RoundToInt(768/aspect)):768;
            result.shot=Project.ShotAt(result.frame)?.name??"工作台摄影机";
            cameraNode=new GameObject("道具深度监看");
            var camera=cameraNode.AddComponent<Camera>();camera.CopyFrom(lens);camera.enabled=false;
            camera.transform.SetPositionAndRotation(lens.transform.position,lens.transform.rotation);
            camera.rect=new Rect(0,0,1,1);camera.aspect=aspect;
            camera.clearFlags=CameraClearFlags.SolidColor;camera.backgroundColor=Color.black;
            camera.allowHDR=false;camera.allowMSAA=false;camera.useOcclusionCulling=false;
            camera.renderingPath=RenderingPath.Forward;
            var planes=GeometryUtility.CalculateFrustumPlanes(camera);
            result.entirelyOutside=renderers.All(r=>!GeometryUtility.TestPlanesAABB(planes,r.bounds));

            full=RenderTexture.GetTemporary(result.width,result.height,24,RenderTextureFormat.ARGB32,RenderTextureReadWrite.Linear,1);
            alone=RenderTexture.GetTemporary(result.width,result.height,24,RenderTextureFormat.ARGB32,RenderTextureReadWrite.Linear,1);
            mask=RenderTexture.GetTemporary(result.width,result.height,0,RenderTextureFormat.ARGB32,RenderTextureReadWrite.Linear,1);
            camera.targetTexture=full;camera.Render();

            // 材质、蒙皮及裁切继续走正常摄影机。临时分层仅存在于这两次同步渲染之间。
            foreach(var r in renderers){
                var obj=r.gameObject;
                if(!originalLayers.ContainsKey(obj)){originalLayers.Add(obj,obj.layer);obj.layer=layer;}
            }
            camera.cullingMask=1<<layer;camera.targetTexture=alone;camera.Render();camera.targetTexture=null;
            var shader=Resources.Load<Shader>("PathTracing/PropDepthCoverage");
            if(!shader || !shader.isSupported)throw new InvalidOperationException("当前图形设备不能读取摄影机深度。");
            comparison=new Material(shader);
            comparison.SetTexture("_Scene",full,RenderTextureSubElement.Depth);
            comparison.SetTexture("_Alone",alone,RenderTextureSubElement.Depth);
            Graphics.Blit(null,mask,comparison);
            RenderTexture.active=mask;
            image=new Texture2D(result.width,result.height,TextureFormat.RGBA32,false,true);
            image.ReadPixels(new Rect(0,0,result.width,result.height),0,0);
            Color32[] pixels=image.GetPixels32();
            for(int y=0;y<result.height;y++)for(int x=0;x<result.width;x++){
                int i=y*result.width+x;bool visible=pixels[i].g>127;
                if(!visible && pixels[i].r<128){pixels[i]=new Color32(19,26,28,255);continue;}
                result.projectedPixels++;
                if(visible)result.visiblePixels++;
                if(x==0)result.touchesLeft=true;
                if(x==result.width-1)result.touchesRight=true;
                if(y==0)result.touchesBottom=true;
                if(y==result.height-1)result.touchesTop=true;
                pixels[i]=visible?new Color32(89,204,165,255):new Color32(238,119,83,255);
            }
            result.occludedPixels=result.projectedPixels-result.visiblePixels;
            if(result.projectedPixels==0)result.status=result.entirelyOutside?"出画":"画内无深度采样";
            else result.status=result.visiblePixels==0?"完全被遮挡":result.occludedPixels==0?"无遮挡":"部分被遮挡";
            image.SetPixels32(pixels);image.Apply();result.image=image;image=null;
            return result;
        }finally{
            foreach(var pair in originalLayers)if(pair.Key)pair.Key.layer=pair.Value;
            if(cameraNode){cameraNode.GetComponent<Camera>().targetTexture=null;Destroy(cameraNode);}
            if(comparison)Destroy(comparison);
            if(image)Destroy(image);
            RenderTexture.active=previousTarget;
            if(mask)RenderTexture.ReleaseTemporary(mask);
            if(alone)RenderTexture.ReleaseTemporary(alone);
            if(full)RenderTexture.ReleaseTemporary(full);
            if(result.frame!=previousFrame)EvaluateScene(Project,previousFrame);
        }
    }

    bool TryCommandCarryReview(string[] args)
    {
        int at=Array.IndexOf(args,"--carry-review");
        if(at<0)return false;
        try{
            if(ProjectPath==null || at+4>=args.Length)throw new ArgumentException("需要已打开的工程和 --carry-review 道具ID 演员ID 起始帧 结束帧。");
            string propId=args[at+1],actorId=args[at+2];
            int first=int.Parse(args[at+3]),last=int.Parse(args[at+4]);
            if(first<0 || last<first || last>=Project.duration)throw new ArgumentException("审片范围超出作品帧。");
            var prop=Project.props.Find(item=>item.id==propId);
            if(prop==null)throw new ArgumentException("找不到审片道具。");
            Vector3 previous=Vector3.zero,boxPrevious=Vector3.zero;
            var prevLeftAnkle=new Dictionary<string,Vector3>();
            var prevRightAnkle=new Dictionary<string,Vector3>();
            var prevPin=new Dictionary<string,Vector2>();
            for(int f=0;f<=last;f++){
                EvaluateScene(Project,f);
                foreach(var a in Project.actors){
                    if(Stage.TryGetFootLockState(a.id,out var la,out var ra,out var pw,out _)){
                        StagePlayback.Route(a,f,out var rp0,out _);
                        StagePlayback.Route(a,Mathf.Min(Project.duration-1,f+1),out var rp1,out _);
                        float spd=Vector3.ProjectOnPlane(rp1-rp0,Vector3.up).magnitude*Project.fps;
                        float stepL=prevLeftAnkle.TryGetValue(a.id,out var pla)?Vector2.Distance(new Vector2(la.x,la.z),new Vector2(pla.x,pla.z)):0f;
                        float stepR=prevRightAnkle.TryGetValue(a.id,out var pra)?Vector2.Distance(new Vector2(ra.x,ra.z),new Vector2(pra.x,pra.z)):0f;
                        Vector2 lastPw=prevPin.TryGetValue(a.id,out var ppw)?ppw:Vector2.zero;
                        prevLeftAnkle[a.id]=la;prevRightAnkle[a.id]=ra;prevPin[a.id]=pw;
                        Vector3 chestEuler=Stage.ReadJointAnatomicalEuler(a.id,"Chest");
                        string st=Stage.ActiveStanceForActor(a.id);
                        float stanceSkate=Mathf.Max((pw.x>=.98f&&lastPw.x>=.98f)?stepL:0f,(pw.y>=.98f&&lastPw.y>=.98f)?stepR:0f);
                        Debug.Log(FormattableString.Invariant($"ACTOR_GAIT frame={f} id={a.id} name={a.name} stance={st} speed={spd:F3} pinL={pw.x:F2} pinR={pw.y:F2} stepL_m={stepL:F4} stepR_m={stepR:F4} skate_m={stanceSkate:F5} chest_pitch={chestEuler.x:F2} chest_yaw={chestEuler.y:F2}"));
                    }
                }
                if(f<first)continue;
                if(!Stage.GetActorFacing(actorId,out var forward,out _) || !Stage.GetActorPosition(actorId,out var position))throw new ArgumentException("找不到审片演员。");
                var root=scenery.PropTransform(propId);
                float gap=Stage.MeasureLegPropGap(actorId,root);
                if(float.IsNaN(gap))throw new InvalidOperationException("缺少可测的道具网格或腿部蒙皮。");
                float turn=f==first?0f:Vector3.Angle(previous,forward)*Project.fps;
                float boxMove=f==first?0f:Vector3.Distance(boxPrevious,root.position);
                float yaw=Mathf.Atan2(forward.x,forward.z)*Mathf.Rad2Deg;
                bool held=Stage.TrySurfaceGrip(propId,out var grip) && grip.applied;
                var wear=PropWear.At(prop,f);
                float palmGap=held?Vector3.Distance(grip.palmPoint,grip.propPoint):-1f;
                float targetError=held && wear.guidedCarry && f>=wear.start+wear.carryBlendFrames?
                    Vector3.Distance(grip.propPoint,position+Quaternion.LookRotation(forward)*wear.offset):-1f;
                float reachGap=0f;
                foreach(var contact in Project.contacts)
                    if(contact.actor==actorId && contact.target==propId && Stage.TryGetContact(contact.id,out var report)&&report.hasPoint)reachGap=report.error;
                Debug.Log(FormattableString.Invariant($"CARRY_REVIEW frame={f} leg_m={gap:F5} yaw={yaw:F3} yaw_deg_s={turn:F3} box_step_m={boxMove:F5} palm_m={palmGap:F5} guide_m={targetError:F5} reach_m={reachGap:F5}"));
                previous=forward;boxPrevious=root.position;
            }
            if(Array.IndexOf(args,"--test-motion-blink")>=0){
                var targetActor=Project.actors.Find(x=>x.id==actorId)??Project.actors[0];
                var r35=MotionBlinkDecimator.ExecuteForActor(this,targetActor,80,160,35f,"upper_com","Chest");
                bool restored=MotionBlinkDecimator.RestoreActor(targetActor);
                Debug.Log(FormattableString.Invariant($"MOTION_BLINK_VERIFY actor={targetActor.name} before={r35.beforeCount} after={r35.afterCount} jitter={r35.jitterCleaned} restored={restored}"));
            }
            Application.Quit(0);
        }catch(Exception e){Debug.LogException(e);Application.Quit(3);}
        return true;
    }

    bool TryCommandPropVisibility(string[] args)
    {
        int at=Array.IndexOf(args,"--prop-visibility");
        if(at<0)return false;
        try{
            if(at+2>=args.Length || Path.GetFullPath(args[at+1])!=ProjectPath)throw new IOException("工程尚未打开。");
            int key=Array.IndexOf(args,"--prop"),f=Array.IndexOf(args,"--frame");
            if(key<0||key+1>=args.Length)throw new ArgumentException("需要 --prop 和道具 ID。");
            int frame=f>=0 && f+1<args.Length?int.Parse(args[f+1]):Frame;
            var sample=MeasurePropVisibility(args[key+1],frame);
            try{
                var path=Path.GetFullPath(args[at+2]);SavePictureBytes(path,sample.image.EncodeToPNG());
                File.WriteAllText(Path.ChangeExtension(path,".json"),JsonUtility.ToJson(sample,true));
                Debug.Log("PROP_VISIBILITY frame="+frame+" restored="+Frame+" visible="+sample.visiblePixels+" alone="+sample.projectedPixels);
            }finally{Destroy(sample.image);}
            Application.Quit(0);
        }catch(Exception e){Debug.LogError(e.Message);Application.Quit(3);}
        return true;
    }
}

public sealed partial class DirectorWorkbench
{
    PropVisibility propVisibility;
    DirectorProject visibilityProject;
    int visibilityRevision;
    void ClearPropVisibility(){if(propVisibility?.image)Destroy(propVisibility.image);propVisibility=null;}
    void PropVisibilityInspector(DirectorDeskColumn c,StageProp p)
    {
        void Measure(int frame){
            ClearPropVisibility();
            try{
                propVisibility=m_App.MeasurePropVisibility(p.id,frame);
                visibilityProject=P;visibilityRevision=m_App.Revision;
            }catch(Exception error){Remember(error.Message);}
        }
        if(B(c.Row(32),"测量道具在镜头里的可见度"))Measure(Frame);
        if(propVisibility==null || propVisibility.prop!=p.id || visibilityProject!=P || visibilityRevision!=m_App.Revision)return;
        var s=propVisibility;
        Small(c,"第 "+s.frame+" 帧 · "+s.shot);
        Small(c,s.status+(s.projectedPixels>0?" · 可见 "+s.Percent.ToString("0.0")+"%":""));
        Small(c,"可见 "+s.visiblePixels+" / 独拍 "+s.projectedPixels+" 像素");
        var image=c.Row(Mathf.Clamp(215f*s.height/s.width,68,180));
        GUI.DrawTexture(image,s.image,ScaleMode.ScaleToFit,false);
        Small(c,"青色可见，橙色被挡 · "+s.width+"×"+s.height);
        string edges=(s.touchesLeft?"左 ":"")+(s.touchesRight?"右 ":"")+(s.touchesTop?"上 ":"")+(s.touchesBottom?"下":"");
        if(edges.Length>0)Small(c,"投影触及画框："+edges);
        Small(c,"统计写入深度的表面。");
        Small(c,"玻璃透光、粒子和景深未计入。");
        var input=c.Row(42);Int(Part(input,0,2),"coverageFrame","指定帧",s.frame);
        if(B(Part(input,1,2),"测指定帧"))Measure(I("coverageFrame",s.frame,0,Last));
    }
}
