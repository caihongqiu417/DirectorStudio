using System;
using UnityEngine;

/* 对战的自动取景。两人始终同框，镜头留在攻击线的同一侧；命中时推近并震动。
   每一拍可以点一种机位（近、低、环绕、俯、过肩），不点就是全身双人。 */
public sealed partial class StagePlayback
{
    struct FightFraming { public float yaw,distance,height,aim,focal; public bool shoulder; }
    static FightFraming Framing(string name)
    {
        switch(name){
            case "close":return new FightFraming{yaw=14,distance=.78f,height=1.3f,aim=1.15f,focal=45};
            case "low":return new FightFraming{yaw=-22,distance=.78f,height=.32f,aim=1.2f,focal=27};
            case "orbit":return new FightFraming{yaw=0,distance=.86f,height=1.3f,aim=1.05f,focal=35};
            case "top":return new FightFraming{yaw=8,distance=.8f,height=4.6f,aim=.8f,focal=30};
            case "shoulder":return new FightFraming{yaw=0,distance=1,height=1.55f,aim=1.1f,focal=32,shoulder=true};
            default:return new FightFraming{yaw=0,distance=1,height=1.25f,aim=1.08f,focal=35};
        }
    }
    static float Jitter(int seed,int frame,int axis)
    {
        uint h=(uint)(seed*73856093^frame*19349663^axis*83492791);h=(h^(h>>13))*1274126177u;h^=h>>16;
        return (h&0xFFFF)/32767.5f-1;
    }

    bool FightCameraSample(DirectorProject project,int frame,CameraKey sample)
    {
        var solve=Fight(project);
        if(solve==null || project.fight.Count==0)return false;
        FightTrack first=null,second=null;
        foreach(var beat in project.fight)
            if(solve.tracks.TryGetValue(beat.attacker??"",out first) && solve.tracks.TryGetValue(beat.defender??"",out second))break;
        if(first==null || second==null)return false;
        int fps=Mathf.Max(1,project.fps);

        // 当前这一拍点的机位，从上一拍的机位平滑换过去
        FightBeat active=null,previous=null;
        foreach(var beat in project.fight){
            if(beat.frame>frame)continue;
            if(active==null || beat.frame>=active.frame){previous=active;active=beat;}
        }
        if(active!=null && solve.tracks.TryGetValue(active.attacker??"",out var curFirst) && solve.tracks.TryGetValue(active.defender??"",out var curSecond)){
            first=curFirst;second=curSecond;
        }
        bool wideGroup=solve.tracks.Count>2 && string.IsNullOrEmpty(active?.camera);

        // 焦点两人或全场群像的中点和连线取前后约半秒的加权平均，镜头不跟着每一步抖。
        Vector3 centre=Vector3.zero,axis=Vector3.zero;float spread=0,total=0;
        int window=Mathf.RoundToInt(fps*.55f);
        for(int d=-window;d<=window;d+=2){
            int f=Mathf.Clamp(frame+d,0,solve.time.Length-1);
            float w=Mathf.Exp(-.5f*d*d/(window*.5f*window*.5f));
            solve.RootAt(first,solve.time[f],out var a,out _);solve.RootAt(second,solve.time[f],out var b,out _);
            var between=b-a;between.y=0;
            if(between.sqrMagnitude>.0025f)axis+=between.normalized*w;
            if(wideGroup){
                Vector3 min=new Vector3(float.MaxValue,0,float.MaxValue),max=new Vector3(float.MinValue,0,float.MinValue),sum=Vector3.zero;
                int count=0;
                foreach(var tr in solve.tracks.Values){
                    Vector3 pos;
                    if(tr.actor.path!=null && tr.actor.path.Count>1 && f<tr.firstActionFrame)Route(tr.actor,f,out pos,out _);
                    else solve.RootAt(tr,solve.time[f],out pos,out _);
                    sum+=pos;count++;
                    min.x=Mathf.Min(min.x,pos.x);min.z=Mathf.Min(min.z,pos.z);
                    max.x=Mathf.Max(max.x,pos.x);max.z=Mathf.Max(max.z,pos.z);
                }
                centre+=(sum/Mathf.Max(1,count))*w;
                spread+=Vector2.Distance(new Vector2(min.x,min.z),new Vector2(max.x,max.z))*w;
            }else{
                centre+=(a+b)*.5f*w;spread+=between.magnitude*w;
            }
            total+=w;
        }
        centre/=total;spread/=total;
        if(axis.sqrMagnitude<1e-6f)axis=Vector3.right;
        axis.Normalize();
        // 开场时镜头在哪一侧，之后一直留在那一侧
        solve.RootAt(first,0,out var a0,out _);solve.RootAt(second,0,out var b0,out _);
        var open=b0-a0;open.y=0;if(open.sqrMagnitude<1e-6f)open=Vector3.right;
        var openSide=Vector3.Cross(Vector3.up,open.normalized);
        float sign=openSide.z>0?-1:1;
        var side=Vector3.Cross(Vector3.up,axis)*sign;

        var now=Framing(active?.camera);var before=Framing(previous?.camera);
        float blend=active==null?1:Mathf.SmoothStep(0,1,Mathf.Clamp01((frame-active.frame)/(fps*.4f)));
        if(now.shoulder!=before.shoulder)blend=1;
        float yaw=Mathf.Lerp(before.yaw,now.yaw,blend),scale=Mathf.Lerp(before.distance,now.distance,blend);
        float height=Mathf.Lerp(before.height,now.height,blend),aimHeight=Mathf.Lerp(before.aim,now.aim,blend),focal=Mathf.Lerp(before.focal,now.focal,blend);
        if(active!=null && active.camera=="orbit")yaw+=Mathf.Lerp(-38,38,Mathf.SmoothStep(0,1,Mathf.Clamp01((frame-active.frame)/(fps*1.8f))));

        float ground=(first.ground+second.ground)*.5f;
        float distance=Mathf.Max(3.9f,spread*.95f+3.3f)*scale;
        Vector3 position=centre+Quaternion.Euler(0,yaw,0)*side*distance+Vector3.up*(ground+height-centre.y);
        Vector3 aim=new Vector3(centre.x,ground+aimHeight,centre.z);
        if(now.shoulder && active!=null && solve.tracks.TryGetValue(active.attacker,out var by) && solve.tracks.TryGetValue(active.defender,out var target)){
            float seconds=solve.time[Mathf.Clamp(frame,0,solve.time.Length-1)];
            solve.RootAt(by,seconds,out var from,out _);solve.RootAt(target,seconds,out var to,out _);
            var line=to-from;line.y=0;line=line.sqrMagnitude>1e-6f?line.normalized:Vector3.forward;
            position=from-line*3.6f+Vector3.Cross(Vector3.up,line)*sign*-1.7f+Vector3.up*(ground+now.height+.35f-from.y);
            aim=to+Vector3.up*(ground+now.aim-to.y);
        }

        // 命中：推近一下，带衰减的震动
        float push=0,roll=0;Vector3 shake=Vector3.zero;
        foreach(var hit in solve.impacts){
            if(hit.frame<0 || frame<hit.frame || hit.kind=="miss" || hit.kind=="dodge")continue;
            float age=(frame-hit.frame)/(float)fps;if(age>.7f)continue;
            float power=hit.power*(hit.kind=="block"?.7f:1);
            push=Mathf.Max(push,.045f*power*Mathf.Exp(-age/.2f));
            float amp=.03f*power*Mathf.Exp(-age/.11f);
            int seed=hit.frame*31+7;
            shake+=(Vector3.up*Jitter(seed,frame,1)+side*0+Vector3.Cross(Vector3.up,side)*Jitter(seed,frame,2))*amp;
            roll+=Jitter(seed,frame,3)*1.1f*power*Mathf.Exp(-age/.12f);
        }
        var toAim=aim-position;
        position+=toAim*Mathf.Min(.12f,push)+shake;aim+=shake*.6f;
        sample.frame=frame;sample.position=position;sample.aim=aim;sample.focal=focal;
        sample.focus=Mathf.Max(.3f,Vector3.Distance(position,aim));sample.aperture=4;sample.roll=roll;sample.targetOffset=Vector3.zero;sample.ease=true;
        return true;
    }
}
