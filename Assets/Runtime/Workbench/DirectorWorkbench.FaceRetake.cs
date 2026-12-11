using System.Collections.Generic;
using System.Linq;
using UnityEngine;

/* 导演在一条实录曲线内改时机和幅度。区间两端固定，外面的样本和其余表情沿用原值。 */
internal static class FaceRetake
{
    internal static List<FaceCaptureKey> Adjust(FaceCaptureSpan source,int first,int last,int from,int to,float delta)
    {
        var keys=new List<FaceCaptureKey>(source.keys.Count+last-first+1);
        keys.AddRange(source.keys.Where(k=>k.frame<first));
        // 单帧窗口允许直接改变端点。保留紧邻的原值，避免稀疏源键在区间外重新插值。
        if(first>source.start&&(keys.Count==0||keys[keys.Count-1].frame<first-1))
            keys.Add(new FaceCaptureKey{frame=first-1,value=source.RawSample(first-1)});
        for(int f=first;f<=last;f++){
            float at=f,amount=0;
            if(first==last || f==to){at=from;amount=1;}
            else if(f<to){
                float t=Mathf.InverseLerp(first,to,f);
                at=Mathf.Lerp(first,from,t);amount=Mathf.SmoothStep(0,1,t);
            }else{
                float t=Mathf.InverseLerp(to,last,f);
                at=Mathf.Lerp(from,last,t);amount=1-Mathf.SmoothStep(0,1,t);
            }
            keys.Add(new FaceCaptureKey{frame=f,value=Mathf.Clamp01(source.RawSample(at)+delta*amount)});
        }
        if(last<source.end&&!source.keys.Exists(k=>k.frame==last+1))
            keys.Add(new FaceCaptureKey{frame=last+1,value=source.RawSample(last+1)});
        keys.AddRange(source.keys.Where(k=>k.frame>last));
        return keys;
    }
}

public sealed partial class DirectorWorkbench
{
    string retakeActor,retakeTarget,retakeId;
    FaceCaptureSpan retakeBefore,retakeDragStart;
    int retakeFirst,retakeLast,retakeControl,retakeAnchor;
    float retakeMouseWeight;
    bool retakeMoved,retakeClose=true,retakeAll=true;

    void OpenFaceRetake(CastActor actor,string target,int frame)
    {
        var curve=actor.faceCurves?.Find(t=>t.target==target)??actor.faceCurves?.FirstOrDefault(t=>t.spans.Count>0);
        if(curve==null||curve.spans.Count==0)return;
        var span=curve.spans.FirstOrDefault(s=>frame>=s.start&&frame<=s.end)??curve.spans.OrderBy(s=>
            Mathf.Min(Mathf.Abs(s.start-frame),Mathf.Abs(s.end-frame))).First();
        OpenFaceRetake(actor,curve,span,frame);
    }

    void OpenFaceRetake(CastActor actor,FaceCaptureCurve curve,FaceCaptureSpan span,int frame)
    {
        retakeActor=actor.id;retakeTarget=curve.target;retakeId=span.id;
        retakeBefore=JsonUtility.FromJson<FaceCaptureSpan>(JsonUtility.ToJson(span));
        int width=Mathf.Min(Mathf.Max(1,P.fps*2),span.end-span.start);
        retakeFirst=Mathf.Clamp(frame-width/2,span.start,span.end-width);retakeLast=retakeFirst+width;
        m_RightScroll=Vector2.zero;m_Drafts.Clear();
        m_App.Seek(Mathf.Clamp(frame,span.start,span.end));
    }

    bool FaceRetakeInspector(DirectorDeskColumn c,CastActor actor)
    {
        var curves=actor.faceCurves;
        if(curves==null||curves.Count==0)return false;
        bool open=retakeActor==actor.id;
        if(B(c.Row(29),open?"返回表情":"局部改演 · 调一条表情曲线",open)){
            if(open){retakeActor=null;retakeBefore=null;return false;}
            OpenFaceRetake(actor,curves[0].target,Frame);open=retakeActor==actor.id;
        }
        if(!open)return false;
        var curve=curves.Find(t=>t.target==retakeTarget);
        var span=curve?.spans.Find(s=>s.id==retakeId);
        if(span==null){retakeActor=null;retakeBefore=null;return false;}
        if(retakeBefore.start!=span.start||retakeBefore.end!=span.end)OpenFaceRetake(actor,curve,span,Frame);
        string ChannelLabel(string id){
            var selected=curves.Find(t=>t.target==id);
            string source=selected.spans.FirstOrDefault()?.sourceColumn??id;
            if(curves.Count(t=>t.spans.Any(s=>s.sourceColumn==source))<2)return CaptureLabel(source);
            return CaptureLabel(source)+" · "+(m_App.Stage.FaceCaptureTargets(actor.id).FirstOrDefault(t=>t.id==id)?.label??id);
        }
        Choose(c,"改哪条表情",curve.target,curves.Select(t=>t.target).ToArray(),
            ChannelLabel,id=>OpenFaceRetake(actor,id,Frame));
        if(curve.target!=retakeTarget)return true;
        if(curve.spans.Count>1){
            Choose(c,"录制区间",span.id,curve.spans.Select(s=>s.id).ToArray(),
                id=>{var s=curve.spans.Find(x=>x.id==id);return s.start+"–"+s.end+" f";},
                id=>{var s=curve.spans.Find(x=>x.id==id);OpenFaceRetake(actor,curve,s,s.start);});
            if(span.id!=retakeId)return true;
        }
        Small(c,span.sourceColumn+"　·　"+span.start+"–"+span.end+" f");
        if(B(c.Row(25),retakeAll?"拖面捕条 · 整次录制":"拖面捕条 · 仅此通道",retakeAll))retakeAll=!retakeAll;
        var range=c.Row(42);
        Int(Part(range,0,2),"retakeIn","从作品帧",retakeFirst);
        Int(Part(range,1,2),"retakeOut","到作品帧",retakeLast);
        if(B(c.Row(26),"显示这段曲线")){
            int a=I("retakeIn",retakeFirst,span.start,span.end),b=I("retakeOut",retakeLast,span.start,span.end);
            if(m_Invalid.Count>0||a>b){Remember("请检查区间首尾。");return true;}
            retakeFirst=a;retakeLast=b;m_Drafts.Clear();
            m_App.Seek(Mathf.Clamp(Frame,a,b));
        }
        DrawFaceRetakeCurve(c.Row(105),span);
        Small(c,"金色 · 当前   灰色 · 进入改演时");
        Small(c,"横拖调时机，上下拖调幅度");
        int center=Mathf.Clamp(Frame,retakeFirst,retakeLast);
        bool interior=center>retakeFirst&&center<retakeLast;
        Small(c,"播放头 "+Frame+" f　·　权重 "+span.Sample(center).ToString("0.000"));
        var timing=c.Row(26);
        bool on=GUI.enabled;
        GUI.enabled=on&&interior&&center>retakeFirst+1;
        if(B(Part(timing,0,2),"早 1 帧"))EditFaceMoment(span,center,center-1,0);
        GUI.enabled=on&&interior&&center<retakeLast-1;
        if(B(Part(timing,1,2),"晚 1 帧"))EditFaceMoment(span,center,center+1,0);
        GUI.enabled=on&&(interior||retakeLast-retakeFirst<=1)&&Frame==center;
        var gain=c.Row(26);
        if(B(Part(gain,0,2),"收轻 0.1"))EditFaceMoment(span,center,center,-.1f);
        if(B(Part(gain,1,2),"加重 0.1"))EditFaceMoment(span,center,center,.1f);
        GUI.enabled=on;
        if(B(c.Row(26),retakeClose?"对照取景 · 面部特写":"对照取景 · 拍摄机位",retakeClose))retakeClose=!retakeClose;
        if(B(c.Row(28),"实拍三帧 · 改演前后"))SampleFaceProof(actor);
        return true;
    }

    void FaceCaptureLane(Rect lane,CastActor actor)
    {
        var curves=actor.faceCurves;
        var curve=(retakeActor==actor.id?curves.Find(t=>t.target==retakeTarget):null)??curves[0];
        foreach(var span in curve.spans){
            var bar=Bar(lane,span.start,span.end+1);
            Segment(bar,CaptureLabel(span.sourceColumn)+"  "+span.start+"–"+span.end,retakeId==span.id?DirectorWorkbenchSkin.Active:ActColor);
            if(!GUI.enabled||!Down(bar))continue;
            if(CaptureActive)CloseCapture();
            Select(View.Cast,actor.id);m_Tab="表情";
            int clicked=FrameAt(Event.current.mousePosition.x);
            OpenFaceRetake(actor,curve,span,clicked);
            var moving=new List<FaceCaptureSpan>();
            int originalDuration=P.duration;
            int lo=-span.start,hi=86399-span.end;
            foreach(var track in curves){
                bool Moves(FaceCaptureSpan s)=>s==span||(retakeAll&&!string.IsNullOrEmpty(span.takeId)&&s.takeId==span.takeId);
                foreach(var part in track.spans.Where(Moves)){
                    moving.Add(part);
                    lo=Mathf.Max(lo,-part.start);hi=Mathf.Min(hi,86399-part.end);
                    foreach(var other in track.spans){
                        if(Moves(other))continue;
                        if(other.end<part.start)lo=Mathf.Max(lo,other.end+1-part.start);
                        if(other.start>part.end)hi=Mathf.Min(hi,other.start-1-part.end);
                    }
                }
            }
            int origin=span.start;
            SetGrip(Track.FaceCapture,origin,origin+lo,origin+hi,frame=>{
                int delta=frame-span.start;
                foreach(var part in moving)ShiftCaptureSpan(part,delta);
                P.duration=Mathf.Max(originalDuration,moving.Max(part=>part.end)+1);
                ShiftCaptureSpan(retakeBefore,delta);retakeFirst+=delta;retakeLast+=delta;
            });
        }
    }

    static void ShiftCaptureSpan(FaceCaptureSpan span,int delta)
    {
        span.start+=delta;span.end+=delta;foreach(var key in span.keys)key.frame+=delta;
    }

    void EditFaceMoment(FaceCaptureSpan span,int from,int to,float delta)
    {
        Commit("局部修改 "+span.sourceColumn,()=>span.keys=FaceRetake.Adjust(span,retakeFirst,retakeLast,from,to,delta));
        m_App.Seek(to);
    }

    void DrawFaceRetakeCurve(Rect plot,FaceCaptureSpan span)
    {
        Fill(plot,DirectorWorkbenchSkin.Well);
        int first=retakeFirst,last=retakeLast,length=last-first;
        float X(float f)=>plot.x+5+(plot.width-10)*(f-first)/Mathf.Max(1,length);
        float Y(float v)=>plot.yMax-5-(plot.height-10)*v;
        void Trace(FaceCaptureSpan data,Color tint,float width){
            var p=new Vector2(X(first),Y(data.Sample(first)));
            int samples=Mathf.Max(1,Mathf.Min(length,Mathf.CeilToInt(plot.width)));
            for(int i=1;i<=samples;i++){
                float f=first+length*i/(float)samples;
                var q=new Vector2(X(f),Y(data.Sample(f)));Segment(p,q,width,tint);p=q;
            }
        }
        Trace(retakeBefore,DirectorWorkbenchSkin.Muted,1);
        Trace(span,DirectorWorkbenchSkin.Gold,2);
        if(Frame>=first&&Frame<=last){
            Fill(new Rect(X(Frame),plot.y,1,plot.height),DirectorWorkbenchSkin.Accent);
            Fill(new Rect(X(Frame)-3,Y(span.Sample(Frame))-3,6,6),Color.white);
        }
        var e=Event.current;int control=GUIUtility.GetControlID(394271,FocusType.Passive);
        int pointer=Mathf.RoundToInt(Mathf.Lerp(first,last,(e.mousePosition.x-plot.x-5)/(plot.width-10)));
        float weight=Mathf.Clamp01((plot.yMax-5-e.mousePosition.y)/(plot.height-10));
        if(GUI.enabled&&e.type==EventType.MouseDown&&e.button==0&&plot.Contains(e.mousePosition)){
            m_App.Seek(pointer);
            if(length<=1||(pointer>first&&pointer<last)){
                retakeControl=control;GUIUtility.hotControl=control;
                retakeAnchor=pointer;retakeMouseWeight=weight;retakeMoved=false;
                retakeDragStart=JsonUtility.FromJson<FaceCaptureSpan>(JsonUtility.ToJson(span));
            }
            e.Use();
        }
        if(retakeControl!=control||retakeDragStart==null)return;
        if(e.type==EventType.MouseDrag){
            int to=length>1?Mathf.Clamp(pointer,first+1,last-1):retakeAnchor;
            if(!retakeMoved){m_App.BeginDrag("拖动 "+span.sourceColumn+" 表演曲线");retakeMoved=true;}
            span.keys=FaceRetake.Adjust(retakeDragStart,first,last,retakeAnchor,to,
                (weight-retakeMouseWeight)/Mathf.Max(.001f,span.gain));
            m_App.Seek(to);e.Use();
        }
        if(e.rawType==EventType.MouseUp){
            if(retakeMoved)m_App.EndDrag();
            GUIUtility.hotControl=0;retakeControl=0;retakeDragStart=null;e.Use();
        }
    }

    void SampleFaceProof(CastActor actor)
    {
        ClearJointProof();
        jointProofFrames=new[]{Mathf.Max(0,Frame-jointProofSpacing),Frame,Mathf.Min(Last,Frame+jointProofSpacing)};
        jointProof.AddRange(m_App.CaptureFaceProof(actor.id,retakeTarget,retakeBefore,jointProofFrames,retakeClose));
        comparingFace=true;
    }
}

public sealed partial class DirectorApp
{
    internal List<Texture2D> CaptureFaceProof(string actorId,string target,FaceCaptureSpan before,int[] frames,bool close)
    {
        var original=JsonUtility.FromJson<DirectorProject>(JsonUtility.ToJson(Project));
        var actor=original.actors.Find(a=>a.id==actorId);
        var spans=actor.faceCurves.Find(c=>c.target==target).spans;
        spans[spans.FindIndex(s=>s.id==before.id)]=before;
        var cam=Stage.FilmCamera;
        Vector3 center=Vector3.zero;float height=0;
        bool framed=close&&Stage.FaceReviewBounds(actorId,target,Project.Aspect,out center,out height);
        float lens=cam.focalLength;
        float gate=Mathf.Max(1,Mathf.Min(cam.sensorSize.y,cam.sensorSize.x/Project.Aspect));
        float distance=Mathf.Max(cam.nearClipPlane*3,height*lens/gate);
        var direction=center-cam.transform.position;
        if(direction.sqrMagnitude<.000001f)direction=cam.transform.forward;
        var rotation=Quaternion.LookRotation(direction,cam.transform.up);
        var position=center-rotation*Vector3.forward*distance;
        return CaptureMonitors(frames.Length*2,544,440,i=>{
            EvaluateScene(i<frames.Length?original:Project,frames[i%frames.Length]);
            if(framed){
                // 两排共用打开对照时的临时机位。CaptureMonitors 退出后会按作品机位重新求值。
                cam.transform.SetPositionAndRotation(position,rotation);cam.focalLength=lens;cam.focusDistance=distance;
                cam.nearClipPlane=Mathf.Clamp(distance*.05f,.0005f,.05f);
            }
        });
    }
}

public sealed partial class StagePlayback
{
    internal bool FaceReviewBounds(string actorId,string target,float aspect,out Vector3 center,out float height)
    {
        center=Vector3.zero;height=0;
        return actors.TryGetValue(actorId,out var actor)&&actor.FaceReviewBounds(target,aspect,out center,out height);
    }

    sealed partial class ActorView
    {
        internal bool FaceReviewBounds(string target,float aspect,out Vector3 center,out float height)
        {
            center=Vector3.zero;height=0;
            if(leftEye&&rightEye){
                float width=Vector3.Distance(leftEye.position,rightEye.position);
                if(width>.00001f){
                    // 用模型自身的眼距取全脸，留出眉顶和下巴；竖画幅另外保证双眼的横向空间。
                    center=(leftEye.position+rightEye.position)*.5f-root.transform.up*(.48f*width);
                    height=width*Mathf.Max(4.5f,3.5f/aspect);
                    return true;
                }
            }
            CaptureTargets();
            if(!captureGroups.TryGetValue(target,out var group))return false;
            bool found=false;var bounds=new Bounds();var baked=new Mesh();
            try{
                foreach(var ch in group.channels){
                    var skin=ch.renderer;var mesh=skin.sharedMesh;
                    if(!mesh.isReadable||!skin.enabled)continue;
                    int last=mesh.GetBlendShapeFrameCount(ch.shape)-1;if(last<0)continue;
                    var offsets=new Vector3[mesh.vertexCount];
                    mesh.GetBlendShapeFrameVertices(ch.shape,last,offsets,null,null);
                    float peak=0;foreach(var d in offsets)peak=Mathf.Max(peak,d.sqrMagnitude);
                    if(peak<=0)continue;
                    skin.BakeMesh(baked,false);var vertices=baked.vertices;
                    for(int i=0;i<vertices.Length;i++){
                        // 小于最大位移十分之一的点忽略，防止导出残留的微小偏移包住整个身体。
                        if(offsets[i].sqrMagnitude<peak*.01f)continue;
                        var world=skin.transform.TransformPoint(vertices[i]);
                        if(found)bounds.Encapsulate(world);else{bounds=new Bounds(world,Vector3.zero);found=true;}
                    }
                }
            }finally{UnityEngine.Object.Destroy(baked);}
            if(!found)return false;
            center=bounds.center;height=Mathf.Max(.001f,bounds.size.magnitude*1.75f/Mathf.Min(1,aspect));
            return true;
        }
    }
}
