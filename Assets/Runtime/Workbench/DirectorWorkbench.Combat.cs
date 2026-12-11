using System;
using System.Linq;
using UnityEngine;

public sealed partial class DirectorApp
{
    // 两位演员、角色动作及事件参数都存入普通工程。调走位或换动作后，重新按现场判断交锋结果。
    internal CombatCue MakeCombat(CastActor attacker,CastActor defender,int frame,bool projectile,bool useActorPerformance=false)
    {
        int fps=Project.fps;
        int launch=frame+Math.Max(2,Mathf.RoundToInt(.45f*fps));
        int impact=launch+Math.Max(2,Mathf.RoundToInt((projectile?.55f:.23f)*fps));
        StagePlayback.Route(attacker,frame,out var a,out _);
        StagePlayback.Route(defender,frame,out var b,out _);
        return new CombatCue{id=DirectorProject.Id(),attacker=attacker.id,defender=defender.id,
            start=frame,launch=launch,impact=impact,recover=impact+Math.Max(3,Mathf.RoundToInt(.55f*fps)),
            useActorPerformance=useActorPerformance,projectile=projectile,reach=projectile?Mathf.Max(2.5f,Vector3.Distance(a,b)+.8f):0};
    }

    internal void AddCombat(CombatCue cue,bool facePartner,ProjectMotion[] motions,FilmShot camera=null,
        Vector3 aimCorrection=default,bool assignPair=true,ConceptBoard reference=null)
    {
        var a=Project.actors.Find(actor=>actor.id==cue.attacker);
        var b=Project.actors.Find(actor=>actor.id==cue.defender);
        if(a==null||b==null||a==b){Status="先放入两位不同演员。";return;}
        if(cue.recover>=86400){Status="交锋结束帧超出作品长度。";return;}
        StagePlayback.Route(a,cue.start,out var first,out _);
        StagePlayback.Route(b,cue.start,out var second,out _);
        Edit("排入双人战斗",()=>{
            foreach(var m in motions)if(MotionBvhMedia.Settings(Project,m.asset)==null)
                Project.importedMotions.Add(JsonUtility.FromJson<ProjectMotion>(JsonUtility.ToJson(m)));
            if(!cue.useActorPerformance && assignPair && motions.Length==2){
                CombatMotionLibrary.SetClip(cue,true,motions[0].asset,!cue.projectile);
                CombatMotionLibrary.SetClip(cue,false,motions[1].asset,!cue.projectile);
            }
            var dir=Vector3.ProjectOnPlane(second-first,Vector3.up);
            if(facePartner && !cue.useActorPerformance && dir.sqrMagnitude>.0001f){
                float yaw=Mathf.Atan2(dir.x,dir.z)*Mathf.Rad2Deg;
                void Face(CastActor actor,Vector3 pos,float angle){
                    var k=actor.path.Find(key=>key.frame==cue.start);
                    if(k==null){k=new MoveKey{frame=cue.start,position=pos};actor.path.Add(k);}
                    k.yaw=angle;
                }
                Face(a,first,yaw);Face(b,second,yaw+180);
            }
            Project.combatCues.Add(cue);Project.duration=Math.Max(Project.duration,cue.PerformanceEnd(Project.fps)+1);
            if (reference != null) Project.boards.Add(reference);
            if(Stage.TryAimCombat(Project,cue,out var offset))cue.aimOffset=offset+aimCorrection;
            else if(!assignPair)throw new InvalidOperationException("请先映射本次交锋使用的手和目标骨骼。");
            if(camera!=null)Project.shots.Add(camera);
        });
    }

    internal FilmShot AddCombatCamera(CombatCue cue)
    {
        var a=Project.actors.Find(v=>v.id==cue.attacker);
        var b=Project.actors.Find(v=>v.id==cue.defender);
        if(a==null||b==null){Status="这段交锋缺少演员。";return null;}
        var existing=Project.shots.Find(s=>s.start==cue.start);
        int nextCut=Project.shots.Where(s=>s.start>cue.start).Select(s=>s.start).DefaultIfEmpty(cue.impact+1).Min();
        int end=Math.Min(cue.impact,nextCut-1);
        if(end<=cue.start){Status="起势后紧接一个切点；将切点后移一帧以上可拍横移。";return null;}
        // 在机位的两个键上量实际蒙皮。演员站上台阶或动作压低重心时，摄影机跟随画面里的身体。
        int originalFrame=Frame;
        Bounds a0,b0,a1,b1;
        Vector3 cameraPosition;
        try{
            Seek(cue.start);
            cameraPosition=Stage.FilmCamera.transform.position;
            if(!Stage.MeasureActorBounds(a.id,out a0)||!Stage.MeasureActorBounds(b.id,out b0)){
                Status="等两名演员的模型就位后再拍横移。";return null;
            }
            Seek(end);
            if(!Stage.MeasureActorBounds(a.id,out a1)||!Stage.MeasureActorBounds(b.id,out b1)){
                Status="等两名演员的模型就位后再拍横移。";return null;
            }
        }finally{Seek(originalFrame);}
        float height=Mathf.Max(a0.size.y,b0.size.y);
        Vector3 along=Vector3.ProjectOnPlane(b0.center-a0.center,Vector3.up);
        if(along.sqrMagnitude<.0001f)along=Vector3.right;
        along.Normalize();
        var side=Vector3.Cross(along,Vector3.up);
        Vector3 center=(a0.center+b0.center)*.5f;
        if(Vector3.Dot(cameraPosition-center,side)<0)side=-side;
        var twoBodies=a0;twoBodies.Encapsulate(b0);
        float bodyWidth=Vector3.Dot(twoBodies.size,new Vector3(Mathf.Abs(along.x),0,Mathf.Abs(along.z)));
        float width=Mathf.Max(twoBodies.size.y*Project.Aspect,bodyWidth)*1.15f;
        float distance=width*40/Stage.FilmCamera.sensorSize.x;
        var p0=center+side*distance-along*(.22f*distance)+Vector3.up*(height*.12f);
        var aim=Vector3.Lerp(a1.center,b1.center,.58f)+Vector3.up*(height*.04f);
        var p1=aim+side*(.88f*distance)+along*(.18f*distance);
        var shot=existing??new FilmShot{id=DirectorProject.Id(),name=a.name+" 与 "+b.name+" · 横移",start=cue.start};
        var first=new CameraKey{frame=cue.start,position=p0,aim=center,focal=40,focus=Vector3.Distance(p0,center),
            aperture=8,bezierMove=true,outHandle=along*(.18f*distance)};
        var last=new CameraKey{frame=end,position=p1,aim=aim,focal=40,focus=Vector3.Distance(p1,aim),
            aperture=6.3f,inHandle=-along*(.18f*distance)};
        // 已跟拍的镜头按各帧的真实目标位置换算偏移，保留镜头的其他键及其跟拍对象。
        if(!string.IsNullOrEmpty(shot.target)){
            int prior=Frame;
            foreach(var key in new[]{first,last}){
                Seek(key.frame);
                if(Stage.TryCameraTarget(shot.target,out var tracked))key.targetOffset=key.aim-tracked;
            }
            Seek(prior);
        }
        Edit("写入交锋横移镜头",()=>{
            if(existing==null)Project.shots.Add(shot);
            shot.keys.RemoveAll(k=>k.frame==first.frame||k.frame==last.frame);
            shot.keys.Add(first);shot.keys.Add(last);
            shot.keys.Sort((left,right)=>left.frame.CompareTo(right.frame));
        });
        return shot;
    }
}

public sealed partial class DirectorWorkbench
{
    string combatAttacker,combatDefender,combatSelection;
    string combatStyle="practical";
    string combatDetailView="";
    bool combatCast,combatFacing=true,combatWithCamera=true,combatDetails;
    void CombatInspector(DirectorDeskColumn c)
    {
        Section(c,"双人战斗");
        var editing=P.combatCues.Find(q=>q.id==combatSelection);
        if(editing!=null&&combatDetailView!=""){
            if(B(c.Row(28),"返回双人排演")){combatDetailView="";m_RightScroll=Vector2.zero;m_Drafts.Clear();return;}
            if(combatDetailView=="表演"){
                CombatPerformanceInspector(c,editing);
                CombatClips(c,editing,true);CombatClips(c,editing,false);
            }else if(combatDetailView=="连排")CombatSequenceInspector(c,editing);
            else CombatEffectsInspector(c,editing);
            return;
        }
        var cast=P.actors.Where(a=>!string.IsNullOrEmpty(a.asset)).ToArray();
        if(cast.Length<2){
            Small(c,"先在片场添加两名演员。");
            if(B(c.Row(28),"＋ 添加演员"))OpenCastLibrary();
            return;
        }
        if(!cast.Any(a=>a.id==combatAttacker))combatAttacker=cast[0].id;
        if(combatDefender==combatAttacker||!cast.Any(a=>a.id==combatDefender))combatDefender=cast.First(a=>a.id!=combatAttacker).id;
        string Name(string id)=>P.actors.Find(a=>a.id==id)?.name??"缺少演员";
        Choose(c,"发起演员",combatAttacker,Array.ConvertAll(cast,a=>a.id),Name,id=>{
            if(id==combatDefender)combatDefender=combatAttacker;combatAttacker=id;
        });
        Choose(c,"对手演员",combatDefender,cast.Where(a=>a.id!=combatAttacker).Select(a=>a.id).ToArray(),Name,id=>combatDefender=id);
        var row=c.Row(27);
        if(B(Part(row,0,2),"近身交锋",!combatCast)){combatCast=false;combatStyle="practical";}
        if(B(Part(row,1,2),"远程施法",combatCast)){combatCast=true;if(combatStyle=="practical")combatStyle="crescent";}
        row=c.Row(26);
        if(B(Part(row,0,3),"近身武戏",combatStyle=="practical"))combatStyle="practical";
        if(B(Part(row,1,3),"月弧",combatStyle=="crescent"))combatStyle="crescent";
        if(B(Part(row,2,3),"霆闪",combatStyle=="storm"))combatStyle="storm";
        row=c.Row(28);
        bool place=B(Part(row,0,2),"配片库动作",tip:"排入交锋，给两位演员配上片库动作。");
        if(B(Part(row,1,2),"交换攻守")){var old=combatAttacker;combatAttacker=combatDefender;combatDefender=old;}
        var cue=P.combatCues.Find(s=>s.id==combatSelection)??P.combatCues.LastOrDefault();
        var attacker=cast.First(a=>a.id==combatAttacker);var defender=cast.First(a=>a.id==combatDefender);
        void Placed(CombatCue added){if(added!=null){combatSelection=added.id;m_ExpandedTracks=true;m_Drafts.Clear();}}
        bool keep=B(c.Row(28),"沿用演员表演 · 加交锋",tip:"保留两人的走位与动作，只按现场判定接触。");
        if((place||keep) && !m_App.ImportingBvh){
            var owner=P;bool face=combatFacing;
            var added=m_App.MakeCombat(attacker,defender,Frame,combatCast,keep);
            DirectorApp.SetCombatStyle(added,combatStyle);
            void Place(ProjectMotion[] motions){
                if(P!=owner)return;
                m_App.AddCombat(added,face,motions,assignPair:!keep);
                if(P.combatCues.Contains(added))Placed(added);
            }
            if(keep)Place(Array.Empty<ProjectMotion>());
            else m_App.PrepareCombatMoves(combatCast?"cast":"strike",Place);
            return;
        }
        void LoadRecipe()=>m_App.ChooseCombatRecipe(null,attacker,defender,combatFacing,combatWithCamera,Placed);
        if(cue==null){
            if(B(c.Row(28),"从文件排入技能演出"))LoadRecipe();
            if(B(c.Row(26),"带入配方中的机位",combatWithCamera))combatWithCamera=!combatWithCamera;
            CombatRecipeShelf(c,null,attacker,defender,Placed);
            return;
        }
        combatSelection=cue.id;
        row=c.Row(28,2);
        Text(Part(row,0,2),"战斗片段",m_Skin.Heading);
        if(B(Part(row,1,2),"攻守连排")){combatDetailView="连排";m_RightScroll=Vector2.zero;m_Drafts.Clear();return;}
        Choose(c,"当前片段",cue.id,P.combatCues.Select(s=>s.id).ToArray(),
            id=>{var s=P.combatCues.Find(k=>k.id==id);return s.start+" f　"+Name(s.attacker)+" → "+Name(s.defender);},
            id=>{m_App.EndCombatRehearsal();combatSelection=id;m_Drafts.Clear();m_App.Seek(P.combatCues.Find(s=>s.id==id).start);});
        bool evaluated=m_App.Stage.TryGetCombat(cue.id,out var result);
        if(evaluated){
            string kind=DirectorApp.CombatOutcome(result.kind);
            string subject=result.surface=="Actor"?Name(result.other):
                result.surface=="Water"?"水面":result.surface=="Ground"?"地面":P.props.Find(p=>p.id==result.other)?.name;
            Small(c,result.resolved?kind+"　"+result.impact+" f　"+subject:"飞行或起势中");
        }
        row=c.Row(29);
        if(B(Part(row,0,2),"看发出帧"))m_App.Seek(cue.launch);
        if(B(Part(row,1,2),"看接触帧")){
            if(!evaluated){m_App.Seek(cue.start);evaluated=m_App.Stage.TryGetCombat(cue.id,out result);}
            m_App.Seek(evaluated?result.impact:cue.impact);
        }
        if(MotionBvhMedia.IsReference(cue.sourceClip) &&
            !(cue.attackTiming!=null && cue.attackTiming.enabled && cue.attackTiming.upperBodyOnly) &&
            B(c.Row(28),"从出手动捕补走位 · 最晚至 "+cue.recover+" 帧"))
            m_App.FillCombatMotionRoute(cue);
        string cameraLabel=P.shots.Exists(s=>s.start==cue.start)?"在起势镜头写入横移键":"＋ 从起势到接触拍横移镜头";
        if(B(c.Row(28),cameraLabel)){
            var shot=m_App.AddCombatCamera(cue);
            if(shot!=null){Select(View.Shot,shot.id);m_App.Seek(shot.start);return;}
        }
        row=c.Row(28);
        if(B(Part(row,0,2),"原速试演"))m_App.PlayCombat(cue,false);
        if(B(Part(row,1,2),"全身素排"))m_App.PlayCombat(cue,true);
        row=c.Row(27);
        if(B(Part(row,0,2),cue.useActorPerformance?"查看表演来源":"调表演节奏")){combatDetailView="表演";combatTimingExpanded=true;m_RightScroll=Vector2.zero;m_Drafts.Clear();return;}
        if(B(Part(row,1,2),"调技能外观")){combatDetailView="技能";m_RightScroll=Vector2.zero;m_Drafts.Clear();return;}
        if(m_App.InCombatRehearsal && B(c.Row(26),"返回拍摄机位"))m_App.EndCombatRehearsal();
        Small(c,"更换当前片段的演出");
        row=c.Row(26);
        if(B(Part(row,0,3),"近身武戏"))m_App.StyleCombat(cue,"practical");
        if(B(Part(row,1,3),"月弧"))m_App.StyleCombat(cue,"crescent");
        if(B(Part(row,2,3),"霆闪"))m_App.StyleCombat(cue,"storm");
        row=c.Row(28);
        if(B(Part(row,0,2),"保存技能演出"))m_App.ChooseCombatRecipe(cue,null,null,false,false,null);
        if(B(Part(row,1,2),"从文件排入"))LoadRecipe();
        if(B(c.Row(26),"带入配方中的机位",combatWithCamera))combatWithCamera=!combatWithCamera;
        CombatRecipeShelf(c,cue,attacker,defender,Placed);
        if(B(c.Row(27),"动作节奏、技能与接触参数",combatDetails))combatDetails=!combatDetails;
        if(!combatDetails)return;
        if(B(c.Row(26),"新片段起势时转向对手",combatFacing))combatFacing=!combatFacing;
        if(B(c.Row(27),"对手可格挡",cue.block))Commit("改变格挡意图",()=>cue.block=!cue.block);
        if(!cue.projectile){
            row=c.Row(27);
            if(B(Part(row,0,2),"徒手 · 按表面",cue.HandContact) && !cue.HandContact)
                Commit("改按徒手表面判定",()=>{cue.reach=0;m_Drafts.Clear();});
            if(B(Part(row,1,2),"按技能范围",!cue.HandContact) && cue.HandContact)
                Commit("改按技能范围判定",()=>{cue.reach=1.1f;m_Drafts.Clear();});
        }
        if(!cue.HandContact && B(c.Row(27),"重新瞄准对手"))m_App.Edit("重新瞄准对手",()=>{
            if(!m_App.Stage.TryAimCombat(P,cue,out var offset))throw new InvalidOperationException("请先对应发起手与对手的目标骨骼。");
            cue.aimOffset=offset;
        });
        row=c.Row(43);Int(Part(row,0,2),"battleStart","起势帧",cue.start);Int(Part(row,1,2),"battleLaunch","发出帧",cue.launch);
        row=c.Row(43);Int(Part(row,0,2),"battleImpact","行程结束帧",cue.impact);Int(Part(row,1,2),"battleRecover","收势帧",cue.recover);
        if(!cue.HandContact){
            row=c.Row(43);Num(Part(row,0,2),"battleReach","行程（米）",cue.reach);Num(Part(row,1,2),"battleRadius","接触半径（米）",cue.radius);
            row=c.Row(43);Num(Part(row,0,2),"battleArc","弧高（米）",cue.arcHeight);Num(Part(row,1,2),"battleStrength","受力强度",cue.strength);
            Vector(c,"battleAim","瞄准偏移（演员局部米）",cue.aimOffset);
        }else Num(c.Row(43),"battleStrength","受力强度",cue.strength);
        Apply(c,"应用时间与轨迹",()=>{
            int start=I("battleStart",cue.start,0,86396),launch=I("battleLaunch",cue.launch,1,86397);
            int impact=I("battleImpact",cue.impact,2,86398),recover=I("battleRecover",cue.recover,3,86399);
            if(start>=launch||launch>=impact||impact>=recover)throw new ArgumentException("需要起势、发出、行程结束、收势依次递增。");
            cue.start=start;cue.launch=launch;cue.impact=impact;cue.recover=recover;
            if(!cue.HandContact){
                cue.reach=F("battleReach",cue.reach,.01f,200);cue.radius=F("battleRadius",cue.radius,.001f,20);
                cue.arcHeight=F("battleArc",cue.arcHeight,-100,100);cue.aimOffset=ReadVector("battleAim",cue.aimOffset);
            }
            cue.strength=F("battleStrength",cue.strength,0,3);P.duration=Math.Max(P.duration,cue.PerformanceEnd(P.fps)+1);
        });
        Choose(c,"发起手",cue.sourceJoint,new[]{"RightHand","LeftHand"},JointName,
            joint=>Commit("更换发起手",()=>cue.sourceJoint=joint));
        if(!cue.HandContact)Choose(c,"瞄准部位",cue.targetJoint,new[]{"Chest","Head","Pelvis"},JointName,
            joint=>Commit("更换瞄准部位",()=>cue.targetJoint=joint));
        Choose(c,"格挡手",cue.guardJoint,new[]{"LeftHand","RightHand"},JointName,
            joint=>Commit("更换格挡手",()=>cue.guardJoint=joint));
        CombatClips(c,cue,true);CombatClips(c,cue,false);
        CombatPerformanceInspector(c,cue);
        CombatEffectsInspector(c,cue);
        if(B(c.Row(26),"移除所选战斗片段"))Commit("移除战斗片段",()=>P.combatCues.Remove(cue));
    }

    void CombatClips(DirectorDeskColumn c,CombatCue cue,bool source)
    {
        if(cue.useActorPerformance)return;
        var actor=P.actors.Find(a=>a.id==(source?cue.attacker:cue.defender));if(actor==null)return;
        var library=CombatMotionLibrary.Installed;
        var options=new[]{""}.Concat(library.Select(entry=>entry.motion.asset))
            .Concat(m_App.Stage.ClipsFor(actor.asset)).Concat(P.importedMotions.Select(m=>m.asset)).Distinct().ToArray();
        Choose(c,source?"发起动作":"受击／防守动作",source?cue.sourceClip:cue.reactionClip,options,
            key=>string.IsNullOrEmpty(key)?(source?"程序出手":"程序防守／受击"):library.FirstOrDefault(entry=>entry.motion.asset==key)?.motion.name??ClipName(key),
            key=>{
                var owner=P;
                void ApplyClip(ProjectMotion motion){
                    if(owner!=P||!P.combatCues.Contains(cue))return;
                    Commit("更换交锋动作",()=>{
                        if(motion!=null&&MotionBvhMedia.Settings(P,key)==null)P.importedMotions.Add(motion);
                        CombatMotionLibrary.SetClip(cue,source,key);
                    });
                }
                var stock=library.FirstOrDefault(entry=>entry.motion.asset==key);
                if(stock!=null&&MotionBvhMedia.Settings(P,key)==null)
                    m_App.PrepareCombatMoves(new[]{stock.motion},prepared=>ApplyClip(prepared[0]));
                else ApplyClip(null);
            });
    }

    void DrawCombatLane(Rect lane)
    {
        foreach(var q in P.combatCues){
            int last=q.PerformanceEnd(P.fps);
            if(last>q.recover)Segment(Bar(lane,q.recover,last+1),"收势续演",MoveColor);
            var bar=Bar(lane,q.start,q.recover+1);
            Segment(bar,q.projectile?"施法":"交锋",q.id==combatSelection?DirectorWorkbenchSkin.Active:ShotColor);
            Marker(lane,q.start,MoveColor,false);Marker(lane,q.launch,VoiceColor,false);
            Marker(lane,q.impact,DirectorWorkbenchSkin.Gold,false);Marker(lane,q.recover,ShotColor,false);
        }
        if(!GUI.enabled||!Down(lane))return;
        float mouse=Event.current.mousePosition.x;
        var pick=P.combatCues.LastOrDefault(q=>mouse>=X(q.start)-5 && mouse<=X(q.recover)+5)
            ??P.combatCues.LastOrDefault(q=>mouse>X(q.recover) && mouse<=X(q.PerformanceEnd(P.fps))+5);
        if(pick==null){m_App.Seek(FrameAt(Event.current.mousePosition.x));return;}
        if(combatSelection!=pick.id)m_App.EndCombatRehearsal();
        Select(View.Combat);combatSelection=pick.id;m_Drafts.Clear();
        if(mouse>X(pick.recover)+5){m_App.Seek(FrameAt(mouse));return;}
        // 窄片段的几个标记可能相邻，命中最近的一帧；按在色条其余位置则整段平移。
        int closest=pick.start;float nearest=Mathf.Abs(mouse-X(closest));
        void Check(int frame){float gap=Mathf.Abs(mouse-X(frame));if(gap<nearest){closest=frame;nearest=gap;}}
        Check(pick.launch);Check(pick.impact);Check(pick.recover);
        if(nearest<=5){
            m_App.Seek(closest);
            if(closest==pick.start)SetGrip(Track.Combat,closest,0,pick.launch-1,f=>pick.start=f);
            else if(closest==pick.launch)SetGrip(Track.Combat,closest,pick.start+1,pick.impact-1,f=>pick.launch=f);
            else if(closest==pick.impact)SetGrip(Track.Combat,closest,pick.launch+1,pick.recover-1,f=>pick.impact=f);
            else SetGrip(Track.Combat,closest,pick.impact+1,Last,f=>pick.recover=f);
            return;
        }
        m_App.Seek(pick.start);
        int launch=pick.launch-pick.start,impact=pick.impact-pick.start,recover=pick.recover-pick.start;
        SetGrip(Track.Combat,pick.start,0,Math.Max(0,Last-recover),f=>{
            pick.start=f;pick.launch=f+launch;pick.impact=f+impact;pick.recover=f+recover;
        });
    }
}
