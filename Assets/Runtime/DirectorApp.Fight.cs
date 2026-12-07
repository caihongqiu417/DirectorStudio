using System;
using System.Collections.Generic;
using System.Linq;
using UnityEngine;

/* 对战的编辑动作。界面上的拖放、按钮和 AI 副导演都调用这里，每一步都是一次可撤销的编辑。 */
public sealed partial class DirectorApp
{
    public static readonly string[] FightElements={"","fire","thunder","frost","wind","gold"};
    public static readonly string[] FightForms={"","orb","wave","strike","pillar","spikes","tornado"};
    public static string FightFormName(string id)=>id=="orb"?"飞弹":id=="wave"?"剑气":id=="strike"?"落雷":id=="pillar"?"光柱":id=="spikes"?"冰锥":id=="tornado"?"旋风":"近身";
    // 选一种技能样子：近身时只给招式附上元素，其余都是远程出手
    public void FightSetForm(string id,string form)=>FightChange(id,"换技能",b=>{
        b.form=form;b.ranged=form!="";
        if(b.ranged && string.IsNullOrEmpty(b.skill))b.skill=form=="spikes"?"frost":form=="tornado"?"wind":form=="pillar"?"gold":form=="wave"?"gold":"thunder";});
    public static readonly string[] FightCameras={"","close","low","orbit","top","shoulder"};
    public static string FightElementName(string id)=>id=="fire"?"火":id=="thunder"?"雷":id=="frost"?"冰":id=="wind"?"风":id=="gold"?"金":"无";
    public static string FightCameraName(string id)=>id=="close"?"近景":id=="low"?"低机位":id=="orbit"?"环绕":id=="top"?"俯拍":id=="shoulder"?"过肩":"全景";
    public static string FightOutcomeName(string id)=>id=="hit"?"命中":id=="dodge"?"闪开":id=="miss"?"落空":id=="block"?"格挡":"自动";

    public CastActor FightActor(string id)=>Project.actors.Find(a=>a.id==id);
    public FightBeat FightBeatById(string id)=>Project.fight.Find(b=>b.id==id);
    public CastActor FightOpponent(string id)
    {
        var mine=FightActor(id);if(mine==null)return null;
        CastActor best=null;float nearest=float.MaxValue;
        foreach(var other in Project.actors){
            if(other==mine)continue;
            float d=(other.position-mine.position).sqrMagnitude;
            if(d<nearest){nearest=d;best=other;}
        }
        return best;
    }
    // 一招在时间线上占多少帧，含蓄势放慢的部分
    public int FightBeatFrames(FightBeat beat)
    {
        var move=FightLibrary.Find(beat.move);
        return move==null?Project.fps:Mathf.CeilToInt(move.duration*1.25f*Project.fps);
    }
    public int FightEndFrame()
    {
        int last=0;foreach(var b in Project.fight)last=Mathf.Max(last,b.frame+FightBeatFrames(b));
        return last;
    }

    void UseFightCamera()
    {
        if(Project.shots.Count==0)Project.shots.Add(new FilmShot{id=DirectorProject.Id(),name="对战取景",auto="fight"});
    }
    void KeepFightLength()
    {
        Project.duration=Mathf.Max(Project.duration,FightEndFrame()+Project.fps*2);
    }

    // 一键开场：两名演员面对面站在演武台的夜雨里，灯光、镜头质感和自动取景都配好。
    public void FightOpen()
    {
        var presets=FilmCastPreset.Installed();
        var loaded=new List<ImportedActorSettings>();
        Run(()=>{foreach(var preset in presets.Take(2))loaded.Add(preset.Load());});
        Edit("开一场对战",()=>{
            for(int i=Project.actors.Count;i<2;i++){
                var settings=i<loaded.Count?loaded[i]:null;
                string asset=settings!=null?settings.asset:Stage.ActorAssets().FirstOrDefault()??"Knight";
                FilmCastPreset.Register(Project,settings);
                Project.actors.Add(new CastActor{id=DirectorProject.Id(),name=settings?.name?.Split('·')[0].Trim()??(i==0?"甲":"乙"),asset=asset});
            }
            Project.actors[0].position=new Vector3(-1.3f,0,0);Project.actors[0].yaw=90;
            Project.actors[1].position=new Vector3(1.3f,0,0);Project.actors[1].yaw=-90;
            foreach(var a in Project.actors.Take(2)){a.path.Clear();a.terrainFollow=false;}
            FightStage("Arena",21.5f,.55f,false);
            UseFightCamera();Project.shutterAngle=180;
            Project.duration=Mathf.Max(Project.duration,Project.fps*8);
            if(string.IsNullOrEmpty(Project.title)||Project.title=="未命名作品")Project.title="我的对战";
        });
    }

    public void FightStage(string set,float hour,float rain,bool asEdit=true)
    {
        void Apply(){
            var s=Project.stage;s.set=set;s.hour=hour;s.rain=rain;s.weather=rain>.05f?"Rain":"Clear";
            bool night=hour>=19||hour<6;
            s.intensity=night?.55f:1;
            var look=Project.look;look.bloom=.4f;look.vignette=.4f;look.filmic=true;look.exposureEV=night?.75f:0;
            Project.lamps.RemoveAll(l=>l.id.StartsWith("fight-",StringComparison.Ordinal));
            if(set!="Arena" && !night)return;
            Project.lamps.Add(new StudioLamp{id="fight-key",name="主光",position=new Vector3(-3.5f,3.6f,-4.5f),color=new Color(1,.8f,.6f),intensity=night?2.0f:.6f,range=14});
            Project.lamps.Add(new StudioLamp{id="fight-rim",name="轮廓光",position=new Vector3(4.5f,3.4f,5.5f),color=new Color(.45f,.62f,1),intensity=night?2.6f:.8f,range=14});
            Project.lamps.Add(new StudioLamp{id="fight-fill",name="补光",position=new Vector3(2,1.4f,-5),color=new Color(.5f,.6f,.8f),intensity=night?.5f:.2f,range=12});
        }
        if(asEdit)Edit("换场地",Apply);else Apply();
    }

    public CastActor FightAddActor(string presetName)
    {
        var preset=FilmCastPreset.Installed().FirstOrDefault(p=>p.name==presetName);
        ImportedActorSettings settings=null;
        if(preset!=null)Run(()=>settings=preset.Load());
        if(preset!=null && settings==null)return null;
        CastActor made=null;
        Edit("添加演员",()=>{
            int n=Project.actors.Count;
            FilmCastPreset.Register(Project,settings);
            made=new CastActor{id=DirectorProject.Id(),name=(settings?.name??presetName).Split('·')[0].Trim(),asset=settings!=null?settings.asset:presetName,
                position=new Vector3(n==0?-1.3f:n==1?1.3f:(n-1)*1.6f,0,n<2?0:1.5f),yaw=n%2==0?90:-90};
            Project.actors.Add(made);
        });
        return made;
    }

    public void FightRemoveActor(string id)
    {
        Edit("移除演员",()=>{
            Project.actors.RemoveAll(a=>a.id==id);
            Project.fight.RemoveAll(b=>b.attacker==id||b.defender==id);
        });
    }

    // 排一招。不给帧号就接在已有招式的后面；不给对手就打离得最近的那个人。
    public FightBeat FightAddBeat(string move,string attacker,int frame=-1,string defender=null)
    {
        var info=FightLibrary.Find(move);
        if(info==null||!info.IsAttack){Status="没有这一招";return null;}
        var by=FightActor(attacker);var target=defender!=null?FightActor(defender):FightOpponent(attacker);
        if(by==null||target==null){Status="先放两名演员";return null;}
        FightBeat beat=null;
        Edit("排一招　"+info.name,()=>{
            beat=new FightBeat{id=DirectorProject.Id(),attacker=by.id,defender=target.id,move=move,
                frame=frame>=0?frame:Project.fight.Count==0?Mathf.RoundToInt(Project.fps*.6f):FightEndFrame()};
            if(info.weapon)beat.skill="gold";
            Project.fight.Add(beat);UseFightCamera();KeepFightLength();
        });
        return Project.fight.Contains(beat)?beat:null;
    }

    public void FightChange(string id,string label,Action<FightBeat> change)
    {
        var beat=FightBeatById(id);if(beat==null)return;
        Edit(label,()=>{change(beat);beat.power=Mathf.Clamp(beat.power,.5f,2);beat.frame=Mathf.Max(0,beat.frame);KeepFightLength();});
    }

    public void FightRemoveBeat(string id)
    {
        if(FightBeatById(id)==null)return;
        Edit("删掉这一招",()=>Project.fight.RemoveAll(b=>b.id==id));
    }

    public void FightClear()
    {
        if(Project.fight.Count==0)return;
        Edit("清空招式",()=>Project.fight.Clear());
    }

    // 这一招实际发生了什么：命中、闪开还是落空，以及接触在哪一帧。
    public FightImpact FightResult(string beatId)
    {
        var impacts=Stage.FightImpacts(Project);
        if(impacts==null)return null;
        FightImpact found=null;
        // 连招有多次接触，取最后一下作为这一招的结果
        foreach(var hit in impacts)if(hit.beat==beatId || hit.beat.StartsWith(beatId+"#",StringComparison.Ordinal))found=hit;
        if(found!=null)return found;
        return null;
    }

    // 一场示范：约二十五秒，连招、技能、换机位、击倒都走一遍。每一招都可以再改。
    public void FightDemo()
    {
        if(Project.actors.Count<2)FightOpen();
        if(Project.actors.Count<2)return;
        string a=Project.actors[0].id,b=Project.actors[1].id;
        Edit("排一场示范",()=>{
            Project.fight.Clear();
            int fps=Project.fps,at=Mathf.RoundToInt(fps*.7f);
            void Beat(string who,string move,float gap,Action<FightBeat> more=null){
                var beat=new FightBeat{id=DirectorProject.Id(),attacker=who,defender=who==a?b:a,move=move,frame=at};
                more?.Invoke(beat);Project.fight.Add(beat);
                at+=FightBeatFrames(beat)+Mathf.RoundToInt(gap*fps);
            }
            Beat(a,"combo_box_b",-.5f);
            Beat(b,"kick_round_r",-.2f,x=>x.camera="close");
            Beat(a,"cross",-.2f,x=>x.outcome="dodge");
            Beat(b,"combo_one_two",-.3f,x=>{x.camera="low";x.power=1.1f;});
            Beat(a,"kick_side_r",-.2f,x=>x.outcome="block");
            Beat(b,"cast_simple",.1f,x=>{x.form="strike";x.ranged=true;x.skill="thunder";x.outcome="dodge";x.camera="shoulder";});
            Beat(a,"blade_draw",-.3f,x=>{x.skill="fire";x.camera="orbit";x.power=1.2f;});
            Beat(b,"cast_double",.2f,x=>{x.form="spikes";x.ranged=true;x.skill="frost";x.camera="low";});
            Beat(a,"cast_simple",.1f,x=>{x.form="wave";x.ranged=true;x.skill="gold";});
            Beat(b,"combo_kata_c",-.2f,x=>x.power=1.1f);
            Beat(a,"kick_spin",.6f,x=>{x.power=1.35f;x.skill="gold";});
            Project.title="雨夜演武台";Project.duration=at+fps*3;
            UseFightCamera();
        });
    }
}
