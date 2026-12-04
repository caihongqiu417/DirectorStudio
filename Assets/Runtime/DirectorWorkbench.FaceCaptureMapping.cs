using System;
using System.Collections.Generic;
using System.Linq;
using UnityEngine;

public sealed partial class DirectorWorkbench
{
    void CaptureMappingControls(DirectorDeskColumn c)
    {
        var source=captureSource;
        var group=c.Row(26);
        if(B(Part(group,0,2),"眼睛与嘴角",!captureMore)){captureMore=false;captureSourceScroll=Vector2.zero;}
        if(B(Part(group,1,2),"全部源通道",captureMore)){captureMore=true;captureSourceScroll=Vector2.zero;}
        if(captureMore)captureChannelSearch=CaptureField(c.Row(40),"搜索源通道",captureChannelSearch,100);
        var visible=source.Channels.Where(n=>captureMore?n.IndexOf(captureChannelSearch,StringComparison.OrdinalIgnoreCase)>=0:EyeOrMouth(n)).ToArray();
        if(visible.Length==0)Small(c,"本组没有匹配的源通道。");
        else{
            var area=c.Row(Math.Min(130,visible.Length*26+2));var list=StartScroll(area,ref captureSourceScroll,visible.Length*26+2);
            foreach(var n in visible){
                bool mapped=captureMap.ContainsKey(n);
                if(B(list.Row(25,1),CaptureLabel(n)+(mapped?"　已对应":"　未对应"),n==captureChannel)&&n!=captureChannel){
                    captureChannel=n;capturePickTarget=false;captureTargetSearch="";UpdateCaptureStats();captureRow=capturePeak;
                    captureBefore=false;DrawCaptureSample();
                }
            }
            GUI.EndScrollView();
        }
        int col=Array.IndexOf(source.Channels,captureChannel);if(col<0)return;
        string current=captureMap.TryGetValue(captureChannel,out var id)?id:"";
        var dest=captureTargets.FirstOrDefault(t=>t.id==current);
        MotionMessage(c,captureChannel+" → "+(string.IsNullOrEmpty(current)?"未对应":dest.label));
        var map=c.Row(27);
        if(B(Part(map,0,2),"选择演员形态",capturePickTarget)){capturePickTarget=!capturePickTarget;captureTargetScroll=Vector2.zero;}
        if(B(Part(map,1,2),"忽略这一通道")&&captureMap.Remove(captureChannel)){captureIssue="";DrawCaptureSample();}
        if(capturePickTarget){
            captureTargetSearch=CaptureField(c.Row(40),"按演员形态名称搜索",captureTargetSearch,120);
            var targets=captureTargets.Where(t=>(t.label??"").IndexOf(captureTargetSearch,StringComparison.OrdinalIgnoreCase)>=0||
                (t.name??"").IndexOf(captureTargetSearch,StringComparison.OrdinalIgnoreCase)>=0).ToArray();
            if(targets.Length==0)Small(c,"没有找到这个形态。");
            else{
                var area=c.Row(Math.Min(121,targets.Length*26+2));var list=StartScroll(area,ref captureTargetScroll,targets.Length*26+2);
                foreach(var t in targets)if(B(list.Row(25,1),t.label,t.id==current,false,t.name)){
                    string used=captureMap.FirstOrDefault(k=>k.Value==t.id&&k.Key!=captureChannel).Key;
                    if(used!=null){captureIssue="此形态已经对应 "+used+"，先在那一项选择「忽略这一通道」。";continue;}
                    captureMap[captureChannel]=t.id;captureIssue="";capturePickTarget=false;
                    captureBefore=false;captureRow=capturePeak;DrawCaptureSample();
                }
                GUI.EndScrollView();
            }
        }
        if(!CaptureRange(out _,out _))return;
        Small(c,"源值 "+source.ValueAt(captureRow,col).ToString("0.00",CI)+"　所选行范围 "+captureMinimum.ToString("0.00",CI)+"–"+captureMaximum.ToString("0.00",CI));
        var trial=c.Row(27);
        if(B(Part(trial,0,2),"只试这个通道",captureSolo)){captureSolo=!captureSolo;captureBefore=false;DrawCaptureSample();}
        if(B(Part(trial,1,2),"定位峰值 · "+capturePeak)){captureRow=capturePeak;captureBefore=false;DrawCaptureSample();}
        if(B(c.Row(29),"回到时间与写入")){captureMapping=false;capturePickTarget=false;}
    }
}

public sealed partial class DirectorApp
{
    internal void PickFaceCsv(Action<string> accept)
    {
        Run(()=>picker.Choose("导入 iPhone 面捕 CSV","ARKit 表情系数","csv",false,WorkingDirectory(),"",accept));
    }
    internal void RenderFaceTrial(CastActor actor,string shape,FaceCaptureCsv source,List<FaceCaptureBinding> bindings,double seconds,
        bool before,bool frontal,Camera camera,RenderTexture target)
    {
        camera.CopyFrom(Stage.FilmCamera);camera.enabled=false;camera.targetTexture=null;
        camera.rect=new Rect(0,0,1,1);camera.aspect=(float)target.width/target.height;
        if(frontal&&Stage.GetActorFacing(actor.id,out var forward,out var head)){
            Vector3 direction=Vector3.ProjectOnPlane(forward,Vector3.up).normalized;
            if(direction.sqrMagnitude<.5f)direction=-Stage.FilmCamera.transform.forward;
            camera.orthographic=false;camera.usePhysicalProperties=false;camera.fieldOfView=27;
            float distance;
            if(!string.IsNullOrEmpty(shape)&&Stage.FaceReviewBounds(actor.id,shape,camera.aspect,out var center,out float height)){
                // 真人大小与仅有头部的模型使用同一画幅。无眼骨时由所选形态实际移动的顶点决定中心。
                head=center;distance=Mathf.Max(.002f,height/(2*Mathf.Tan(.5f*camera.fieldOfView*Mathf.Deg2Rad)));
            }else{
                distance=Mathf.Max(.12f,(Stage.MeasureActorBounds(actor.id,out var bounds)?bounds.size.y:1.7f)*.52f);
            }
            camera.nearClipPlane=Mathf.Clamp(distance*.04f,.0001f,.02f);
            camera.transform.SetPositionAndRotation(head+direction*distance,Quaternion.LookRotation(-direction,Vector3.up));
        }else camera.transform.SetPositionAndRotation(Stage.FilmCamera.transform.position,Stage.FilmCamera.transform.rotation);
        try{
            if(!before&&bindings.Count>0)Stage.PreviewFaceCapture(actor.id,source,bindings,seconds);
            DrawWristCamera(camera,target);
        }finally{
            // 恢复同一作品帧。导演此时保存、校样或取消，只会取到已确认的表情。
            EvaluateScene(Project,Frame);
        }
    }
}
