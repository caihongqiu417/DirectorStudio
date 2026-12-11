using System.Linq;
using System.Collections.Generic;
using UnityEngine;

public sealed partial class DirectorWorkbench
{
    string timingPoseId,timingJoint;
    PoseWeightPoint selectedWeight;
    int curveDrag;
    readonly List<Texture2D> jointProof=new List<Texture2D>();
    int[] jointProofFrames;
    int jointProofSpacing=2;
    bool comparingFace;

    bool JointTimingInspector(DirectorDeskColumn c,ActorPoseKey pose)
    {
        if(pose.joints==null || pose.joints.Count==0)return false;
        bool open=timingPoseId==pose.id;
        if(B(c.Row(29),open?"返回姿势设置":"各关节起势与收势",open)){
            timingPoseId=open?null:pose.id;
            timingJoint=pose.joints[0].joint;selectedWeight=null;m_Drafts.Clear();m_RightScroll=Vector2.zero;open=!open;
        }
        if(!open)return false;
        var joint=pose.joints.Find(j=>j.joint==timingJoint)??pose.joints[0];
        Choose(c,"定时的关节",joint.joint,pose.joints.Select(j=>j.joint).ToArray(),JointName,id=>{
            timingJoint=id;selectedWeight=null;m_Drafts.Clear();
        });
        int room=Mathf.Max(0,Last-pose.start-pose.EnvelopeFrames+1);
        var delay=c.Row(28);
        if(B(Part(delay,0,2),"早 1 帧") && joint.delayFrames>0)
            Commit("关节提前一帧",()=>joint.delayFrames--);
        if(B(Part(delay,1,2),"晚 1 帧") && joint.delayFrames<room)
            Commit("关节延后一帧",()=>joint.delayFrames++);
        int first=pose.start+joint.delayFrames;
        Small(c,"开始 "+first+" f　·　比整段晚 "+joint.delayFrames+" 帧");
        var plot=c.Row(107);
        Fill(plot,DirectorWorkbenchSkin.Well);
        int duration=pose.Length;
        Vector2 ToPlot(float frame,float w)=>new Vector2(plot.x+5+(plot.width-10)*frame/Mathf.Max(1,duration-1),
            plot.yMax-5-(plot.height-10)*(w+1f)/3);
        var zero=ToPlot(0,0);
        Fill(new Rect(plot.x,zero.y,plot.width,1),DirectorWorkbenchSkin.Line);
        var one=ToPlot(0,1);
        Fill(new Rect(plot.x,one.y,plot.width,1),DirectorWorkbenchSkin.Line);
        void Trace(JointOffset part,Color color){
            var previous=ToPlot(0,pose.JointWeight(part,pose.start));
            int samples=Mathf.Min(100,Mathf.Max(1,duration-1));
            for(int i=1;i<=samples;i++){
                int f=Mathf.RoundToInt((duration-1)*i/(float)samples);
                var current=ToPlot(f,pose.JointWeight(part,pose.start+f));
                Segment(previous,current,part==joint?2:1,color);previous=current;
            }
        }
        foreach(var other in pose.joints)if(other!=joint)Trace(other,DirectorWorkbenchSkin.Muted);
        Trace(joint,DirectorWorkbenchSkin.Gold);
        if(Frame>=pose.start && Frame<pose.start+duration){
            var play=ToPlot(Frame-pose.start,0);
            Fill(new Rect(play.x,plot.y,1,plot.height),DirectorWorkbenchSkin.Accent);
        }
        Small(c,"金色 · "+JointName(joint.joint)+"　灰色 · 其他关节");
        Small(c,"0 保持原动作；1 到达所设角度");
        Small(c,"负值反向预备；超过 1 越过目标");
        if(B(c.Row(28),"看三帧表演对照")){
            SampleJointProof(pose);return true;
        }
        bool own=joint.curve!=null && joint.curve.Count>0;
        if(B(c.Row(27),own?"恢复整段曲线":"单独编辑这条曲线")){
            Commit("修改关节时间曲线",()=>joint.curve=own?null:pose.CopyEnvelope());
            selectedWeight=null;return true;
        }
        if(!own)return true;
        if(!joint.curve.Contains(selectedWeight))selectedWeight=null;
        int span=Mathf.Max(1,pose.EnvelopeFrames-1);
        var evt=Event.current;
        int control=GUIUtility.GetControlID(371085,FocusType.Passive);
        foreach(var p in joint.curve){
            var spot=ToPlot(joint.delayFrames+p.time*span,pose.weight*p.weight);
            var box=new Rect(spot.x-5,spot.y-5,10,10);
            Fill(box,p==selectedWeight?Color.white:DirectorWorkbenchSkin.Gold);
            if(evt.type==EventType.MouseDown && evt.button==0 && box.Contains(evt.mousePosition)){
                selectedWeight=p;m_Drafts.Clear();
                m_App.Seek(first+Mathf.RoundToInt(p.time*span));
                m_App.BeginDrag("拖动关节姿势控制点");curveDrag=control;GUIUtility.hotControl=control;evt.Use();
            }
        }
        if(curveDrag==control && selectedWeight!=null && evt.type==EventType.MouseDrag){
            int offset=Mathf.RoundToInt((evt.mousePosition.x-plot.x-5)/(plot.width-10)*(duration-1))-joint.delayFrames;
            MoveWeightPoint(joint,selectedWeight,offset,span);
            float value=3*(plot.yMax-5-evt.mousePosition.y)/(plot.height-10)-1;
            if(pose.weight>0)selectedWeight.weight=Mathf.Clamp(value/pose.weight,-1,2);
            m_App.Seek(first+Mathf.RoundToInt(selectedWeight.time*span));m_App.PreviewDrag();evt.Use();
        }
        if(curveDrag==control && evt.rawType==EventType.MouseUp){
            curveDrag=0;GUIUtility.hotControl=0;m_App.EndDrag();evt.Use();
        }
        if(B(c.Row(26),"在播放头设点")){
            int f=Frame-first;
            if(f<0 || f>=pose.EnvelopeFrames){Remember("请先把播放头移到本关节的时间区间。");return true;}
            var existing=joint.curve.Find(p=>Mathf.RoundToInt(p.time*span)==f);
            if(existing!=null){selectedWeight=existing;m_Drafts.Clear();return true;}
            float value=pose.weight>0?pose.JointWeight(joint,Frame)/pose.weight:0;
            selectedWeight=new PoseWeightPoint(f/(float)span,value);
            Commit("添加关节姿势控制点",()=>{joint.curve.Add(selectedWeight);joint.curve.Sort((a,b)=>a.time.CompareTo(b.time));});
        }
        if(selectedWeight==null){Small(c,"点曲线上的方点，可改帧和幅度。");return true;}
        var row=c.Row(43);
        Int(Part(row,0,2),"jointTimeFrame","作品帧",first+Mathf.RoundToInt(selectedWeight.time*span));
        Num(Part(row,1,2),"jointTimeValue","姿势倍数",selectedWeight.weight);
        if(B(c.Row(26),"应用控制点")){
            int frame=I("jointTimeFrame",Frame,first,first+pose.EnvelopeFrames-1);
            float val=F("jointTimeValue",selectedWeight.weight,-1,2);
            if(m_Invalid.Count>0){Remember("请检查 "+m_Invalid[0]);return true;}
            Commit("调整关节姿势控制点",()=>{MoveWeightPoint(joint,selectedWeight,frame-first,span);selectedWeight.weight=val;});
            m_App.Seek(first+Mathf.RoundToInt(selectedWeight.time*span));
        }
        if(B(c.Row(25),selectedWeight.linear?"进入此点 · 匀速":"进入此点 · 缓入缓出"))
            Commit("改变关节控制点插值",()=>selectedWeight.linear=!selectedWeight.linear);
        if(joint.curve.Count>1 && B(c.Row(25),"删除此控制点"))
            Commit("删除关节姿势控制点",()=>{joint.curve.Remove(selectedWeight);selectedWeight=null;});
        return true;
    }

    static void MoveWeightPoint(JointOffset joint,PoseWeightPoint point,int offset,int span)
    {
        int idx=joint.curve.IndexOf(point);
        int lo=idx==0?0:Mathf.FloorToInt(joint.curve[idx-1].time*span+.0001f)+1;
        int hi=idx+1==joint.curve.Count?span:Mathf.CeilToInt(joint.curve[idx+1].time*span-.0001f)-1;
        if(lo<=hi)point.time=Mathf.Clamp(offset,lo,hi)/(float)span;
    }
    void ClearJointProof()
    {
        foreach(var pic in jointProof)if(pic!=null)Destroy(pic);
        jointProof.Clear();
    }
    void SampleJointProof(ActorPoseKey pose)
    {
        ClearJointProof();
        comparingFace=false;
        jointProofFrames=new[]{Mathf.Max(0,Frame-jointProofSpacing),Frame,Mathf.Min(Last,Frame+jointProofSpacing)};
        jointProof.AddRange(m_App.CaptureJointProof(Actor.id,pose.id,jointProofFrames));
    }
    void JointProofWindow()
    {
        Fill(new Rect(0,0,m_Width,m_Height),DirectorWorkbenchSkin.Background);
        Text(new Rect(18,10,192,35),comparingFace?"三帧面部表演对照":"三帧表演对照",m_Skin.Heading);
        if(B(new Rect(204,10,142,32),"相隔 "+jointProofSpacing+" 帧")){
            jointProofSpacing=jointProofSpacing==1?2:jointProofSpacing==2?4:1;
            if(comparingFace)SampleFaceProof(Actor);
            else SampleJointProof(Actor.poses.Find(p=>p.id==timingPoseId));
        }
        bool escape=Event.current.type==EventType.KeyDown && Event.current.keyCode==KeyCode.Escape;
        if(B(new Rect(m_Width-131,10,113,32),"返回曲线") || escape){
            if(escape)Event.current.Use();
            ClearJointProof();return;
        }
        if(jointProof.Count!=6)return;
        float w=(m_Width-52)/3f,space=(m_Height-68)/2;
        for(int row=0;row<2;row++){
            float top=55+row*space;
            string label=comparingFace?(row==0?"进入本次改演时":"当前面部表演"):(row==0?"同起同收":"导演设置的关节时间");
            Text(new Rect(18,top,240,24),label,m_Skin.Heading);
            for(int i=0;i<3;i++){
                float x=18+i*(w+8);
                var picture=new Rect(x,top+29,w,space-61);
                GUI.DrawTexture(picture,jointProof[row*3+i],ScaleMode.ScaleToFit,false);
                if(B(new Rect(x,picture.yMax+2,w,25),jointProofFrames[i]+" f  ·  定位",Frame==jointProofFrames[i]))
                    m_App.Seek(jointProofFrames[i]);
            }
        }
    }
}

public sealed partial class DirectorApp
{
    internal List<Texture2D> CaptureJointProof(string actorId,string poseId,int[] frames)
    {
        // 比较工程只替换该姿势的关节定时。原工程仍拥有全部编辑结果，摄影机和其余表演一致。
        var baseline=JsonUtility.FromJson<DirectorProject>(JsonUtility.ToJson(Project));
        var pose=baseline.actors.Find(a=>a.id==actorId).poses.Find(p=>p.id==poseId);
        foreach(var joint in pose.joints){joint.delayFrames=0;joint.curve=null;}
        return CaptureMonitors(frames.Length*2,448,380,i=>
            EvaluateScene(i<frames.Length?baseline:Project,frames[i%frames.Length]));
    }
}
