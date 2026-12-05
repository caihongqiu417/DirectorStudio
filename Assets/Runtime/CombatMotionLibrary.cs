using System;
using System.IO;
using System.Linq;
using UnityEngine;

/* 内置对戏表演使用与外部 BVH 相同的内容引用。选用前只准备源文件，由调用者一次提交轨道和素材。 */
[Serializable]
internal sealed class CombatMotionLibrary
{
    [Serializable] internal sealed class Entry{public string role;public ProjectMotion motion;}
    public Entry[] moves;
    static Entry[] installed;
    internal static Entry[] Installed=>installed??(installed=JsonUtility.FromJson<CombatMotionLibrary>(
        File.ReadAllText(Path.Combine(Application.streamingAssetsPath,"Examples","Motions","combat.json"))).moves);

    internal static ProjectMotion[] Default(string style)
    {
        string source=style=="cast"?"cast":style=="counter"?"counter":"strike";
        string reaction=style=="dodge"?"dodge":style=="block"?"blockHit":style=="counter"?"hitHeavy":"hit";
        return new[]{Installed.First(m=>m.role==source).motion,Installed.First(m=>m.role==reaction).motion};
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
    internal void PlaceCombatMove(CastActor actor,ProjectMotion motion,int frame)
    {
        PrepareCombatMoves(new[]{motion},prepared=>{
            if(!Project.actors.Contains(actor))return;
            var item=prepared[0];var binding=Stage.BindRehearsal(actor,item);
            if(!binding.available)throw new InvalidDataException(binding.summary);
            var source=MotionBvhMedia.Get(item.asset);
            int length=1+(int)Math.Ceiling(Math.Max(0,source.Duration*(double)Project.fps-.0001));
            Edit("排入 "+item.name,()=>{
                if(MotionBvhMedia.Settings(Project,item.asset)==null)Project.importedMotions.Add(item);
                actor.actions.Add(new ActionCue{clip=item.asset,start=frame,length=length,blend=Math.Min(3,length-1),
                    trimSourceEnd=true,sourceEndSeconds=source.Duration});
                Project.duration=Math.Max(Project.duration,frame+length);
            });
        });
    }
}

public sealed partial class DirectorWorkbench
{
    bool combatLibraryOpen;
    string combatMotionRole="cast";
    void CombatMotionControls(DirectorDeskColumn c,CastActor actor)
    {
        if(B(c.Row(28),"对戏动作库",combatLibraryOpen))combatLibraryOpen=!combatLibraryOpen;
        if(!combatLibraryOpen)return;
        var entries=CombatMotionLibrary.Installed;
        Choose(c,"表演",combatMotionRole,Array.ConvertAll(entries,m=>m.role),
            id=>Array.Find(entries,m=>m.role==id).motion.name,id=>combatMotionRole=id);
        var chosen=Array.Find(entries,m=>m.role==combatMotionRole).motion;
        if(B(c.Row(26),"在当前帧排入"+chosen.name) && !m_App.ImportingBvh)m_App.PlaceCombatMove(actor,chosen,Frame);
    }
}
