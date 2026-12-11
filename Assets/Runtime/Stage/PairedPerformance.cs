using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using UnityEngine;

/* 动作库中同时录下的两位表演者。入轨后，两条普通身体动作和各自的走位均可单独再编辑。 */
[Serializable]
internal sealed class PairedPerformance
{
    public string name;
    public ProjectMotion a,b;
    public int firstA,firstB;
    public float metersPerUnit;

    [Serializable] internal sealed class Library {public PairedPerformance[] takes;}
    static Library library;
    internal static PairedPerformance[] Installed=>(library??(library=JsonUtility.FromJson<Library>(
        File.ReadAllText(Path.Combine(Application.streamingAssetsPath,"Examples","Motions","paired.json"))))).takes;

    // 按作品帧比较拟合后的走位与实录。腰部横移出现超过 1 cm 的偏离时保留一个可拖的路点。
    internal static SortedSet<int> RouteSamples(Vector3[] travel)
    {
        var keep=new SortedSet<int>{0,travel.Length-1};
        var spans=new Stack<(int first,int last)>();spans.Push((0,travel.Length-1));
        while(spans.Count>0){
            var span=spans.Pop();int split=-1;float worst=.01f*.01f;
            for(int i=span.first+1;i<span.last;i++){
                float t=(i-span.first)/(float)(span.last-span.first);
                float error=(travel[i]-Vector3.Lerp(travel[span.first],travel[span.last],t)).sqrMagnitude;
                if(error>worst){worst=error;split=i;}
            }
            if(split>=0){
                keep.Add(split);spans.Push((span.first,split));spans.Push((split,span.last));
            }
        }
        return keep;
    }

    internal static List<MoveKey> Route(Vector3[] travel,Vector3 origin,float yaw,int start)
    {
        var rotation=Quaternion.Euler(0,yaw,0);
        return RouteSamples(travel).Select(i=>new MoveKey{frame=start+i,yaw=yaw,position=origin+rotation*travel[i]}).ToList();
    }
}

public sealed partial class DirectorApp
{
    internal void RehearsePair(CastActor a,CastActor b,PairedPerformance take,int frame,bool writeTravel,bool installed,bool matchSpacing=false)
    {
        if(a==null||b==null||a==b||take.a==null||take.b==null){Status="请选择两位演员和两条同步动捕。";return;}
        if(Exporting||Tracing||ImportingBvh)return;
        if(!installed){Run(()=>PlacePairedTakes(a,b,take,frame,writeTravel,matchSpacing));return;}

        string folder=Path.Combine(Application.streamingAssetsPath,"Examples");
        var entries=new[]{take.a,take.b};
        var paths=Array.ConvertAll(entries,m=>Path.Combine(folder,MotionBvhMedia.Relative(m.asset)));
        ReadBvhFiles(paths,"正在读取双人同期动捕",files=>{
            if(!Project.actors.Contains(a)||!Project.actors.Contains(b))return;
            for(int i=0;i<files.Length;i++){
                if(files[i].key!=entries[i].asset)throw new InvalidDataException("双人动捕与片库记录不符。");
                MotionBvhMedia.Accept(files[i]);
            }
            PlacePairedTakes(a,b,take,frame,writeTravel,matchSpacing);
        });
    }

    void PlacePairedTakes(CastActor a,CastActor b,PairedPerformance take,int frame,bool writeTravel,bool matchSpacing)
    {
        var entries=new[]{take.a,take.b};
        var actors=new[]{a,b};
        var clips=Array.ConvertAll(entries,m=>MotionBvhMedia.Get(m.asset));
        // 两台记录有不同采样率时共用同一秒数；任一记录结束时两条时间线同时收尾。
        if(take.firstA<0||take.firstA>=clips[0].FrameCount||take.firstB<0||take.firstB>=clips[1].FrameCount)
            throw new InvalidDataException("动作起始采样帧超出源文件范围。");
        float[] starts={take.firstA*clips[0].FrameTime,take.firstB*clips[1].FrameTime};
        float duration=Mathf.Min(clips[0].Duration-starts[0],clips[1].Duration-starts[1]);
        int fps=Project.fps,length=1+(int)Math.Ceiling(duration*fps-.0001);
        if(frame<0||frame+length>86400)throw new InvalidDataException("同期动捕超出作品的可编辑帧数。");
        var cues=new ActionCue[2];
        var routes=new List<MoveKey>[2];
        bool match=writeTravel&&matchSpacing&&take.metersPerUnit>0;
        Quaternion studioFromSource=Quaternion.identity;
        Vector3 sourceStart=default,studioStart=default;
        MoveKey previousPartner=null;
        for(int i=0;i<2;i++){
            var actor=actors[i];
            var motion=MotionBvhMedia.Settings(Project,entries[i].asset)??entries[i];
            var binding=Stage.BindRehearsal(actor,motion);
            if(!binding.HasWalkingLegs)throw new InvalidDataException(actor.name+" 的髋、膝、踝映射不全，请先在动作库检查对应。");
            if(writeTravel && actor.path.Any(k=>k.frame>frame && k.frame<frame+length))
                throw new InvalidDataException(actor.name+" 在这段已有走位。可选择保留导演走位，或移开已有路点。");
            var travel=binding.CaptureTravel(starts[i],writeTravel?length:1,fps,out float yawCorrection);
            cues[i]=new ActionCue{clip=motion.asset,start=frame,length=length,blend=0,sourceSeconds=starts[i],
                trimSourceEnd=true,sourceEndSeconds=starts[i]+duration,sourceYawDegrees=yawCorrection};
            if(writeTravel){
                StagePlayback.Route(actor,frame,out var position,out var yaw);
                if(match){
                    var sample=new Vector3[binding.SourceJointCount];
                    binding.MeasureGait(starts[i],sample,out _,out _,out _,out var facing);
                    if(i==0){
                        studioStart=position;sourceStart=sample[0];
                        studioFromSource=Quaternion.Euler(0,yaw,0)*Quaternion.Inverse(facing);
                    }else{
                        // 两份录制共用同一原点。使用本方演员作锚，保留同场对手原有的相对站位与朝向。
                        var offset=studioFromSource*Vector3.ProjectOnPlane(sample[0]-sourceStart,Vector3.up)*take.metersPerUnit;
                        position=new Vector3(studioStart.x+offset.x,position.y,studioStart.z+offset.z);
                        var forward=studioFromSource*facing*Vector3.forward;
                        yaw=Mathf.Atan2(forward.x,forward.z)*Mathf.Rad2Deg;
                        if(frame>0&&!actor.path.Any(k=>k.frame==frame-1)){
                            StagePlayback.Route(actor,frame-1,out var oldPosition,out var oldYaw);
                            previousPartner=new MoveKey{frame=frame-1,position=oldPosition,yaw=oldYaw};
                        }
                    }
                }
                routes[i]=PairedPerformance.Route(travel,position,yaw,frame);
            }
        }
        Edit("双人同期动捕 · "+take.name,()=>{
            for(int i=0;i<2;i++){
                var actor=actors[i];
                if(MotionBvhMedia.Settings(Project,entries[i].asset)==null)
                    Project.importedMotions.Add(JsonUtility.FromJson<ProjectMotion>(JsonUtility.ToJson(entries[i])));
                actor.actions.Add(cues[i]);
                if(routes[i]!=null){
                    if(match&&i==1){
                        actor.path.RemoveAll(k=>k.frame==frame);
                        if(previousPartner!=null)actor.path.Add(previousPartner);
                    }else if(actor.path.Any(k=>k.frame==frame))routes[i].RemoveAt(0);
                    actor.path.AddRange(routes[i]);actor.path.Sort((x,y)=>x.frame.CompareTo(y.frame));
                }
            }
            Project.duration=Math.Max(Project.duration,frame+length);
        });
    }
}

public sealed partial class DirectorWorkbench
{
    bool pairOpen,pairTravel=true,pairCustom,pairSpacing=true;
    bool pairCustomSpacing;
    static readonly string[] PairUnits={"厘米","米","毫米","英寸"};
    string pairUnit="厘米";
    string pairPartner,pairTake,pairFirst,pairSecond;
    void PairedMotionControls(DirectorDeskColumn c,CastActor actor)
    {
        if(B(c.Row(28),"双人同期动捕",pairOpen))pairOpen=!pairOpen;
        if(!pairOpen)return;
        var partners=P.actors.Where(other=>other!=actor && !string.IsNullOrEmpty(other.asset)).ToArray();
        if(partners.Length==0){Small(c,"先在片场添加另一位已选角的演员。");return;}
        if(!partners.Any(p=>p.id==pairPartner))pairPartner=partners[0].id;
        Choose(c,"对手演员",pairPartner,Array.ConvertAll(partners,p=>p.id),id=>P.actors.Find(p=>p.id==id).name,s=>pairPartner=s);
        if(P.importedMotions.Count>=2 && B(c.Row(26),pairCustom?"来源 · 工程中的两条动捕":"来源 · 同步录制片库"))
            pairCustom=!pairCustom;
        var installed=PairedPerformance.Installed;
        PairedPerformance selected;
        bool custom=pairCustom&&P.importedMotions.Count>=2;
        if(custom){
            var keys=P.importedMotions.Select(m=>m.asset).ToArray();
            if(Array.IndexOf(keys,pairFirst)<0)pairFirst=keys[0];
            if(Array.IndexOf(keys,pairSecond)<0)pairSecond=keys[1];
            string Title(string key)=>MotionBvhMedia.Settings(P,key).name;
            Choose(c,actor.name,pairFirst,keys,Title,s=>pairFirst=s);
            Choose(c,"对手动作",pairSecond,keys,Title,s=>pairSecond=s);
            Num(c.Row(42),"pairFirstA","本方起始采样帧",0);
            Num(c.Row(42),"pairFirstB","对手起始采样帧",0);
            selected=new PairedPerformance{name="工程动捕",a=MotionBvhMedia.Settings(P,pairFirst),b=MotionBvhMedia.Settings(P,pairSecond),
                firstA=I("pairFirstA",0,0,MotionBvhMedia.Get(pairFirst).FrameCount-1),
                firstB=I("pairFirstB",0,0,MotionBvhMedia.Get(pairSecond).FrameCount-1)};
        }else{
            if(!installed.Any(t=>t.name==pairTake))pairTake=installed[0].name;
            Choose(c,"双人表演",pairTake,Array.ConvertAll(installed,t=>t.name),s=>s,s=>pairTake=s);
            selected=Array.Find(installed,t=>t.name==pairTake);
        }
        if(B(c.Row(26),pairTravel?"走位 · 写入实录路点":"走位 · 保留导演走位"))pairTravel=!pairTravel;
        bool match=custom?pairCustomSpacing:selected.metersPerUnit>0 && pairSpacing;
        if(pairTravel && (custom || selected.metersPerUnit>0)){
            if(B(c.Row(26),match?"两人起点 · 还原实录间距与朝向":"两人起点 · 保留片场站位")){
                match=!match;
                if(custom)pairCustomSpacing=match;else pairSpacing=match;
            }
            if(custom && match){
                Choose(c,"录制单位",pairUnit,PairUnits,s=>s,s=>pairUnit=s);
                selected.metersPerUnit=pairUnit switch{
                    "米"=>1f,"毫米"=>.001f,"英寸"=>.0254f,_=>.01f
                };
                Small(c,"两条动捕需共用同一个录制原点。");
            }
        }
        if(B(c.Row(28),"在当前帧给两人排入表演") && !m_App.ImportingBvh)
            m_App.RehearsePair(actor,P.actors.Find(p=>p.id==pairPartner),selected,Frame,pairTravel,!custom,match);
    }
}
