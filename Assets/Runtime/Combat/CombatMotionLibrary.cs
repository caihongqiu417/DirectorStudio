using System;
using System.IO;
using System.Linq;
using UnityEngine;

/* 内置对戏表演使用与外部 BVH 相同的内容引用。选用前只准备源文件，由调用者一次提交轨道和素材。 */
[Serializable]
internal sealed class CombatMotionLibrary
{
    [Serializable] internal sealed class Entry
    {
        public string role;public ProjectMotion motion;
        public int firstSample,lastSample;
        public bool defenseFromStart;
    }
    public Entry[] moves;
    static Entry[] installed;
    internal static Entry[] Installed=>installed??(installed=JsonUtility.FromJson<CombatMotionLibrary>(
        File.ReadAllText(Path.Combine(Application.streamingAssetsPath,"Examples","Motions","combat.json"))).moves);

    internal static ProjectMotion[] Default(string style)
    {
        string source=style=="cast"?"cast":"cmuBoxing";
        string reaction=style=="cast"?"hit":style=="dodge"?"cmuDodge":"cmuGuard";
        return new[]{Installed.First(m=>m.role==source).motion,Installed.First(m=>m.role==reaction).motion};
    }
    // 片库给出可再剪的源采样窗。导演手调的速度曲线继续留在该片段。
    internal static void SetClip(CombatCue cue,bool attacking,string key,bool naturalTiming=false)
    {
        if(attacking)cue.sourceClip=key;else cue.reactionClip=key;
        var entry=Installed.FirstOrDefault(e=>e.motion.asset==key);
        if(!attacking)cue.defenseFromStart=entry!=null && entry.defenseFromStart;
        var take=attacking?cue.attackTiming:cue.reactionTiming;
        if(entry==null||entry.firstSample==0&&entry.lastSample==0){
            if(take!=null){take.sourceIn=0;take.sourceOut=0;}
            return;
        }
        var source=MotionBvhMedia.Get(key);
        if(take==null||naturalTiming)take=new CombatTakeTiming();
        take.enabled=true;
        // 新排的真人对戏在收势后留半秒给原动作。导演可在表演打点里各自调整两人的余量。
        if(naturalTiming)take.settleSeconds=.5f;
        take.sourceIn=entry.firstSample*source.FrameTime;
        take.sourceOut=entry.lastSample>0?entry.lastSample*source.FrameTime:0;
        if(attacking)cue.attackTiming=take;else cue.reactionTiming=take;
    }

}

public sealed partial class DirectorApp
{
    internal void PrepareCombatMoves(string style,Action<ProjectMotion[]> ready)=>PrepareCombatMoves(CombatMotionLibrary.Default(style),ready);
    internal void PrepareCombatMoves(ProjectMotion[] moves,Action<ProjectMotion[]> ready)
    {
        string folder=Path.Combine(Application.streamingAssetsPath,"Examples");
        var paths=Array.ConvertAll(moves,m=>Path.Combine(folder,MotionBvhMedia.Relative(m.asset)));
        ReadBvhFiles(paths,"正在准备对戏动作",files=>{
            var prepared=new ProjectMotion[files.Length];
            for(int i=0;i<files.Length;i++){
                if(files[i].key!=moves[i].asset)throw new InvalidDataException("对戏片库与文件不符："+moves[i].name);
                MotionBvhMedia.Accept(files[i]);
                prepared[i]=MotionBvhMedia.Settings(Project,files[i].key)??JsonUtility.FromJson<ProjectMotion>(JsonUtility.ToJson(moves[i]));
            }
            ready(prepared);
        });
    }
    internal void PlaceCombatMove(CastActor actor,ProjectMotion motion,int frame,int first=0,int last=-1,bool travel=false)
    {
        PrepareCombatMoves(new[]{motion},prepared=>{
            if(!Project.actors.Contains(actor))return;
            var item=prepared[0];
            var source=MotionBvhMedia.Get(item.asset);
            if(last<0)last=source.FrameCount-1;
            PlaceMotionRange(actor,item,frame,first,last,3,travel);
        });
    }
}

