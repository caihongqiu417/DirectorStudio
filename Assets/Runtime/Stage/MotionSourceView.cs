using System;
using UnityEngine;

/* 片库里的原动捕预演。在 BVH 自己的骨架、位移和时钟上排练，可看出源素材本来怎样换重心。 */
internal sealed class MotionSourceView
{
    readonly BvhClip clip;
    readonly Quaternion[] rotations;
    readonly Vector3[] translations;
    internal readonly Vector3[] joints,ends;
    internal readonly int first,last;
    internal Bounds bounds;
    internal int Frame {get;private set;}
    internal bool Playing {get;private set;}
    double startTime;

    internal MotionSourceView(BvhClip clip,int first,int last)
    {
        this.clip=clip;this.first=first;this.last=last;
        int count=clip.Names.Length;
        rotations=new Quaternion[count];translations=new Vector3[count];joints=new Vector3[count];ends=new Vector3[count];
        // 按固定的源空间取景，脚下的参照线在全段内保持不动。选段变化时才重新量范围。
        Sample(first);bounds=new Bounds(joints[0],Vector3.zero);
        int step=Math.Max(1,Mathf.CeilToInt((last-first)/96f));
        for(int f=first;;f=Math.Min(last,f+step)){
            Sample(f);
            for(int j=0;j<count;j++){bounds.Encapsulate(joints[j]);bounds.Encapsulate(ends[j]);}
            if(f==last)break;
        }
        Sample(first);
    }

    void Sample(int frame)
    {
        Frame=frame;clip.Sample(frame*clip.FrameTime,rotations,translations);
        for(int j=0;j<joints.Length;j++){
            int parent=clip.Parents[j];var offset=clip.Offsets[j]+translations[j];
            if(parent<0)joints[j]=offset;
            else{
                joints[j]=joints[parent]+rotations[parent]*offset;
                rotations[j]=rotations[parent]*rotations[j];
            }
            ends[j]=joints[j]+rotations[j]*clip.EndOffsets[j];
        }
    }
    internal void Seek(int frame){Playing=false;Sample(Mathf.Clamp(frame,first,last));}
    internal void Toggle(double now)
    {
        Tick(now);Playing=!Playing;
        if(Playing){if(Frame==last)Sample(first);startTime=now-(Frame-first)*(double)clip.FrameTime;}
    }
    internal void Tick(double now)
    {
        if(!Playing)return;
        int frame=first+(int)((now-startTime)/clip.FrameTime)%(last-first+1);
        if(frame!=Frame)Sample(frame);
    }
}

public sealed partial class DirectorWorkbench
{
    MotionSourceView motionSourceView;
    int motionSourceAngle=45;

    void ShowSourceMotion(DirectorDeskColumn c,BvhClip clip)
    {
        if(!int.TryParse(motionFirst,out int first)||!int.TryParse(motionLast,out int last)||first<0||last<first||last>=clip.FrameCount){
            MotionMessage(c,"先在「排入时间线」填写有效的起止采样帧。");return;
        }
        double now=Time.realtimeSinceStartupAsDouble;
        if(motionSourceView==null||motionSourceView.first!=first||motionSourceView.last!=last){
            motionSourceView=new MotionSourceView(clip,first,last);
            motionSourceView.Toggle(now);
        }
        var view=motionSourceView;view.Tick(now);
        var row=c.Row(29);
        if(B(Part(row,0,3),view.Playing?"暂停":"原速循环",view.Playing))view.Toggle(now);
        if(B(Part(row,1,3),"转 45°"))motionSourceAngle=(motionSourceAngle+45)%360;
        Text(Part(row,2,3),view.Frame+" f",m_Skin.Center);
        var box=c.Row(210);
        if(Event.current.type==EventType.Repaint){
            Fill(box,DirectorWorkbenchSkin.Well);
            float yaw=motionSourceAngle*Mathf.Deg2Rad,x=Mathf.Cos(yaw),z=Mathf.Sin(yaw);
            var span=view.bounds.size;
            float scale=Mathf.Min((box.width-20)/Mathf.Max(.001f,Mathf.Abs(x)*span.x+Mathf.Abs(z)*span.z),
                (box.height-16)/Mathf.Max(.001f,span.y));
            Vector2 Point(Vector3 p){
                p-=view.bounds.center;
                return box.center+new Vector2((x*p.x+z*p.z)*scale,-p.y*scale);
            }
            var floor=Point(view.bounds.min).y;
            Fill(new Rect(box.x+5,floor,box.width-10,1),DirectorWorkbenchSkin.Line);
            for(int j=0;j<view.joints.Length;j++){
                var point=Point(view.joints[j]);int parent=clip.Parents[j];
                if(parent>=0)Segment(Point(view.joints[parent]),point,2,Color.white);
                if(clip.EndOffsets[j].sqrMagnitude>0)Segment(point,Point(view.ends[j]),2,Color.white);
            }
        }
        int scrub=Mathf.RoundToInt(GUI.HorizontalSlider(c.Row(20),view.Frame,first,Math.Max(first+1,last)));
        if(scrub!=view.Frame)view.Seek(scrub);
        MotionMessage(c,"原骨架按素材采样率播放。脚下横线取自此段的最低点，取景固定，可看脚步和身体实际走了多远。");
    }
}
