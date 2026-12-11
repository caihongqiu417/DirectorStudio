using System;
using System.IO;
using System.Linq;
using UnityEngine;

/* 导演把自己排好的交锋另存为 .directorskill。复用普通作品包携带动捕与署名；
   其中只有一段相对时间的战斗和可选的双人相对机位，演员和场地由使用者选择。 */
public sealed partial class DirectorApp
{
    internal static void SetCombatStyle(CombatCue cue,string style)
    {
        CombatEffects.SetStyle(cue,style=="practical"?"basic":style);
        if(!cue.useActorPerformance)CombatPerformance.SetStyle(cue,style);
        if(style=="practical"){cue.effects.trail=false;cue.effects.impact=false;cue.effects.charge=false;}
    }

    internal void StyleCombat(CombatCue cue,string style)
    {
        int prior=Frame;
        Seek(cue.start);bool had=Stage.TryGetCombat(cue.id,out var before);
        Edit("更换这段交锋的演出",()=>SetCombatStyle(cue,style));
        bool now=Stage.TryGetCombat(cue.id,out var after);Seek(prior);
        if(had&&now&&(before.kind!=after.kind||before.impact!=after.impact))
            Status="演出已更新　"+CombatOutcome(before.kind)+" "+before.impact+" f → "+CombatOutcome(after.kind)+" "+after.impact+" f";
    }

    internal static string CombatOutcome(string kind)=>kind=="Hit"?"命中演员":kind=="Block"?"格挡":
        kind=="Environment"?"击中场景":kind=="Miss"?"落空":"演算中";

    // 在已求值的场景取样，台阶和地形已体现在脚下。贴身时以身高量级保持构图，拉远后按两人的间距换算。
    Matrix4x4 CombatFrame(CastActor a,CastActor b)
    {
        if(!Stage.GetActorPosition(a.id,out var p)||!Stage.GetActorPosition(b.id,out var q))
            throw new InvalidOperationException("请先放好参与交锋的两名演员。");
        Stage.GetActorFacing(a.id,out var forward,out var headA);Stage.GetActorFacing(b.id,out _,out var headB);
        var along=Vector3.ProjectOnPlane(q-p,Vector3.up);
        var rotation=Quaternion.LookRotation(along.sqrMagnitude>.0001f?along:forward);
        float scale=Mathf.Max(.01f,Mathf.Max(along.magnitude,Mathf.Max(headA.y-p.y,headB.y-q.y)));
        return Matrix4x4.TRS((p+q)*.5f,rotation,Vector3.one*scale);
    }

    static void TransformSkillCamera(CameraKey key,Matrix4x4 matrix)
    {
        key.position=matrix.MultiplyPoint3x4(key.position);key.aim=matrix.MultiplyPoint3x4(key.aim);
        key.outHandle=matrix.MultiplyVector(key.outHandle);key.inHandle=matrix.MultiplyVector(key.inHandle);
        key.focus*=matrix.MultiplyVector(Vector3.right).magnitude;key.targetOffset=Vector3.zero;
    }

    internal void ExportCombatRecipe(CombatCue cue,string path)
    {
        var a=Project.actors.Find(x=>x.id==cue.attacker);var b=Project.actors.Find(x=>x.id==cue.defender);
        var part=JsonUtility.FromJson<CombatCue>(JsonUtility.ToJson(cue));
        int last=cue.PerformanceEnd(Project.fps);
        var recipe=new DirectorProject{fps=Project.fps,title=Path.GetFileNameWithoutExtension(path),duration=1+last-cue.start};
        int prior=Frame;
        try{
            // 保存导演相对自动瞄准做的偏移。复用时同样的偏移以新演员的局部方向生效。
            if(!Stage.TryAimCombat(Project,cue,out var originalAim))throw new InvalidDataException("请在两名演员上指定发起手和目标骨骼。");
            part.aimOffset-=originalAim;
            part.id=part.attacker=part.defender="";
            part.launch-=cue.start;part.impact-=cue.start;part.recover-=cue.start;part.start=0;
            recipe.combatCues.Add(part);
            var reference = Project.boards.Find(board => board.id == part.referenceBoard);
            if (reference != null)
            {
                var copy = JsonUtility.FromJson<ConceptBoard>(JsonUtility.ToJson(reference));
                copy.frame = 0;
                copy.shot = "";
                copy.feet.Clear();
                recipe.boards.Add(copy);
            }
            else
            {
                part.referenceBoard = "";
            }
            recipe.importedMotions.AddRange(Project.importedMotions.Where(m=>m.asset==part.sourceClip||m.asset==part.reactionClip));
            var shot=Project.shots.Find(s=>s.start==cue.start);
            if(shot!=null){
                Seek(cue.start);
                var relative=CombatFrame(a,b).inverse;
                var copy=new FilmShot{name=shot.name};
                foreach(var source in shot.keys.Where(k=>k.frame>=cue.start&&k.frame<=last)){
                    var key=JsonUtility.FromJson<CameraKey>(JsonUtility.ToJson(source));
                    if(!string.IsNullOrEmpty(shot.target)){
                        Seek(key.frame);
                        if(Stage.TryCameraTarget(shot.target,out var point))key.aim=point+key.targetOffset;
                    }
                    TransformSkillCamera(key,relative);key.frame-=cue.start;copy.keys.Add(key);
                }
                if(copy.keys.Count>0)recipe.shots.Add(copy);
            }
        }finally{Seek(prior);}
        ProjectPackage.Pack(ProjectPackage.Stage(recipe,ProjectPath),path,default);
        Status="技能演出已保存　"+recipe.title;
    }

    internal CombatCue ImportCombatRecipe(string path,CastActor a,CastActor b,int start,bool facing,bool withCamera)
    {
        string source=ProjectPackage.Unpack(path,Application.temporaryCachePath,default);
        try{
            var recipe=ProjectPackage.OpenLocal(source);
            if(recipe.combatCues?.Count!=1||recipe.actors.Count!=0||recipe.shots.Count>1)
                throw new InvalidDataException("请选择由「保存技能演出」导出的 .directorskill 文件。");
            var cue=recipe.combatCues[0];
            if(cue.start!=0||cue.launch<=0||cue.impact<=cue.launch||cue.recover<=cue.impact)
                throw new InvalidDataException("技能的四个时间点必须依次递增。");
            foreach(var binding in new[]{(a,cue.sourceClip),(b,cue.reactionClip)}){
                string clip=binding.Item2;
                if(string.IsNullOrEmpty(clip)||MotionBvhMedia.IsReference(clip)||Stage.ClipsFor(binding.Item1.asset).Contains(clip))continue;
                throw new InvalidDataException(binding.Item1.name+" 缺少模型自带的动作 "+clip+"；可在源工程换成动捕再保存。");
            }
            int ConvertFrame(int f)=>checked(start+(int)Math.Round(f*(double)Project.fps/recipe.fps,MidpointRounding.AwayFromZero));
            var shot=withCamera?recipe.shots.FirstOrDefault():null;
            if(shot!=null){
                if(Project.shots.Exists(s=>s.start==start))throw new InvalidDataException("此帧已有机位。可关闭「带入机位」或换一个起势帧。");
                Seek(start);
                var world=CombatFrame(a,b);
                shot.id=DirectorProject.Id();shot.name=a.name+" 与 "+b.name+" · "+recipe.title;shot.start=start;
                foreach(var key in shot.keys){TransformSkillCamera(key,world);key.frame=ConvertFrame(key.frame);}
                // 降帧率后多个源键可能落在同一格，保留该格最后一枚。
                shot.keys=shot.keys.GroupBy(k=>k.frame).Select(g=>g.Last()).OrderBy(k=>k.frame).ToList();
            }
            cue.id=DirectorProject.Id();cue.attacker=a.id;cue.defender=b.id;cue.start=start;
            cue.launch=Math.Max(start+1,ConvertFrame(cue.launch));cue.impact=Math.Max(cue.launch+1,ConvertFrame(cue.impact));
            cue.recover=Math.Max(cue.impact+1,ConvertFrame(cue.recover));
            foreach(var timing in new[]{cue.attackTiming,cue.reactionTiming})
                if(timing!=null)timing.shoulderDelay=ConvertFrame(timing.shoulderDelay)-start;
            var reference = recipe.boards.Find(board => board.id == cue.referenceBoard);
            if (reference != null)
            {
                BoardMedia.Cache(recipe, source);
                reference.id = DirectorProject.Id();
                reference.shot = "";
                reference.frame = start;
                cue.referenceBoard = reference.id;
            }
            else
            {
                cue.referenceBoard = "";
            }

            var offset=cue.aimOffset;
            AddCombat(cue,facing,recipe.importedMotions.ToArray(),shot,offset,false,reference);
            return Project.combatCues.Contains(cue)?cue:null;
        }finally{ProjectPackage.RemoveOwned(Path.GetDirectoryName(source));}
    }

    internal void ChooseCombatRecipe(CombatCue cue,CastActor a,CastActor b,bool facing,bool withCamera,Action<CombatCue> placed)
    {
        if(picker.Open||Exporting||Tracing)return;
        var owner=Project;int start=Frame;bool open=cue==null;
        Run(()=>picker.Choose(open?"使用技能演出":"保存技能演出","技能演出","directorskill",!open,
            WorkingDirectory(),open?"":"我的技能.directorskill",path=>{
                if(Project!=owner)return;
                if(open)placed(ImportCombatRecipe(path,a,b,start,facing,withCamera));
                else ExportCombatRecipe(cue,path);
            }));
    }

    internal static string[] SavedCombatRecipes()
    {
        string shelf=Path.Combine(ProjectFiles.Documents,"我的技能演出");
        return Directory.Exists(shelf)?Directory.GetFiles(shelf,"*.directorskill").OrderBy(p=>p,StringComparer.CurrentCultureIgnoreCase).ToArray():Array.Empty<string>();
    }

    internal void CollectCombatRecipe(CombatCue cue,string name)
    {
        Run(()=>{
            name=(name??"").Trim();
            if(name.Length==0||name=="."||name==".."||name.IndexOfAny(Path.GetInvalidFileNameChars())>=0)
                throw new InvalidDataException("请填写能作为文件名的演出名称。");
            string shelf=Path.Combine(ProjectFiles.Documents,"我的技能演出");Directory.CreateDirectory(shelf);
            string dest=Path.Combine(shelf,name+".directorskill");
            if(File.Exists(dest))throw new IOException("已有同名收藏，请另取一个名称。");
            ExportCombatRecipe(cue,dest);
        });
    }

    internal void PlaceSavedRecipe(string path,CastActor a,CastActor b,bool facing,bool camera,Action<CombatCue> placed)
    {
        Run(()=>placed(ImportCombatRecipe(path,a,b,Frame,facing,camera)));
    }
}

public sealed partial class DirectorWorkbench
{
    bool combatShelfOpen;
    string[] savedCombat=Array.Empty<string>();
    string chosenRecipe="";
    void CombatRecipeShelf(DirectorDeskColumn c,CombatCue cue,CastActor a,CastActor b,Action<CombatCue> placed)
    {
        if(B(c.Row(27),"我的技能演出",combatShelfOpen)){
            combatShelfOpen=!combatShelfOpen;
            if(combatShelfOpen)savedCombat=DirectorApp.SavedCombatRecipes();
        }
        if(!combatShelfOpen)return;
        if(cue!=null){
            Str(c,"skillShelfName","收藏名称","我的交锋");
            if(B(c.Row(27),"收藏当前片段和同帧机位")){
                m_App.CollectCombatRecipe(cue,S("skillShelfName","我的交锋"));savedCombat=DirectorApp.SavedCombatRecipes();
            }
        }
        if(savedCombat.Length==0){Small(c,"排好一段交锋后，可在这里收藏，换工程继续使用。");return;}
        if(!savedCombat.Contains(chosenRecipe))chosenRecipe=savedCombat[0];
        Choose(c,"已收藏",chosenRecipe,savedCombat,Path.GetFileNameWithoutExtension,path=>chosenRecipe=path);
        if(B(c.Row(28),"在当前帧排给这两名演员"))m_App.PlaceSavedRecipe(chosenRecipe,a,b,combatFacing,combatWithCamera,placed);
    }
}
