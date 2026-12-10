using System;
using System.Globalization;
using System.Linq;
using UnityEngine;

namespace CinematicDirector
{
    public sealed partial class CastWorkbench
    {
        static readonly string[] LimbNames={"左手","右手","左脚","右脚"};
        static readonly string[] TargetNames={"另一演员","场中摆件","固定位置"};
        static readonly HumanBodyBones[] ContactBones={
            HumanBodyBones.Chest,HumanBodyBones.Head,HumanBodyBones.Hips,
            HumanBodyBones.LeftShoulder,HumanBodyBones.RightShoulder,HumanBodyBones.Spine,
            HumanBodyBones.LeftHand,HumanBodyBones.RightHand,HumanBodyBones.Neck,
            HumanBodyBones.LeftLowerArm,HumanBodyBones.RightLowerArm,HumanBodyBones.UpperChest,
            HumanBodyBones.LeftLowerLeg,HumanBodyBones.RightLowerLeg,HumanBodyBones.LeftFoot,HumanBodyBones.RightFoot};
        static readonly string[] BoneNames={"胸","头","骨盆","左肩","右肩","脊背","左手","右手","颈",
            "左肘","右肘","上胸","左膝","右膝","左脚","右脚"};
        static readonly string[] AxisNames={"X","Y","Z"};
        static readonly Color EndpointTint=new Color(.33f,.94f,.90f);
        static readonly Color TargetTint=new Color(1f,.75f,.32f);

        bool editContacts,pickingContact,showBones,showContactOffset;
        float contactMovieLength=float.PositiveInfinity;
        string contactId,contactNotice="",reactionOffsetText;
        CastContactClip contactDraft;
        CastLimb newContactLimb=CastLimb.RightHand;
        readonly string[] contactTimeText=new string[4],contactOffsetText=new string[3];

        // 原有无参数入口可供独立宿主继续使用，导演工作台传入真实作品长度。
        public void DrawEditor(float duration)
        {
            contactMovieLength=duration;
            DrawEditor();
        }

        CastContactClip SelectedContact(CastActorData actor)=>actor.contacts?.Find(c=>c.id==contactId);

        void DrawContacts(CastActorData actor)
        {
            bool hasClips=actor.contacts!=null && actor.contacts.Count>0;
            if(!hasClips)newContactLimb=(CastLimb)GUILayout.Toolbar((int)newContactLimb,LimbNames);
            if(GUILayout.Button("从此帧新增接触"))
            {
                float start=Mathf.Min(lastTime,Mathf.Max(0,contactMovieLength-1f/24f));
                var created=AddContact(actor.id,newContactLimb,start,Mathf.Min(contactMovieLength,start+1));
                if(created!=null)ChooseContact(created);
            }
            if(actor.contacts==null || actor.contacts.Count==0)return;

            var clips=actor.contacts;
            int selectedClip=clips.FindIndex(c=>c.id==contactId);
            if(selectedClip<0){selectedClip=0;ChooseContact(clips[0]);}
            int next=GUILayout.SelectionGrid(selectedClip,clips.Select(c=>$"{LimbNames[(int)c.limb]} {c.start:0.##}–{c.end:0.##} s").ToArray(),Math.Min(2,clips.Count));
            if(next!=selectedClip)ChooseContact(clips[next]);
            var clip=clips[next];
            if(contactDraft!=clip)ReadContactDraft(clip);

            int limb=GUILayout.Toolbar((int)clip.limb,LimbNames);
            if(limb!=(int)clip.limb) {clip.limb=(CastLimb)limb;newContactLimb=clip.limb;}
            DrawContactStatus(actor,clip);
            DrawContactTarget(actor,clip);
            clip.stopAtScenery=GUILayout.Toggle(clip.stopAtScenery,"遇到布景停下");
            if(clip.targetKind==CastContactTarget.Actor)DrawContactReaction(clip);
            DrawContactTimes(clip);
            DrawContactOffset(clip);
            if(GUILayout.Button("移除这段接触"))
            {
                RemoveContact(actor.id,clip.id);contactId=null;contactDraft=null;pickingContact=false;
            }
            if(!string.IsNullOrEmpty(contactNotice))GUILayout.Label(contactNotice,new GUIStyle(GUI.skin.label){wordWrap=true});
        }

        void ChooseContact(CastContactClip clip)
        {
            contactId=clip.id;pickingContact=false;contactNotice="";showBones=false;
            newContactLimb=clip.limb;
            ReadContactDraft(clip);
        }

        static string Meter(float value)=>value.ToString("0.###",CultureInfo.InvariantCulture);

        void ReadContactDraft(CastContactClip clip)
        {
            contactDraft=clip;
            contactTimeText[0]=Meter(clip.start);contactTimeText[1]=Meter(clip.end);
            contactTimeText[2]=Meter(clip.fadeIn);contactTimeText[3]=Meter(clip.fadeOut);
            reactionOffsetText=Meter(clip.reactionBeatOffset);
            for(int i=0;i<3;i++)contactOffsetText[i]=Meter(clip.localPoint[i]);
        }

        void DrawContactStatus(CastActorData actor,CastContactClip clip)
        {
            if(!TryContactSample(actor.id,clip.id,out var s))return;
            string label=s.status switch {
                CastContactStatus.Inactive=>"区间外",CastContactStatus.Reached=>"已够到",CastContactStatus.Approaching=>"靠近中",
                CastContactStatus.OutOfReach=>"够不到",CastContactStatus.MissingTarget=>"目标未找到",
                CastContactStatus.MissingRig=>"骨骼未绑定",CastContactStatus.Superseded=>"同一手脚有优先片段",
                CastContactStatus.Obstructed=>"被布景挡住"+(s.obstacle?" · "+s.obstacle.name:""),_=>""};
            GUILayout.Label(s.hasPoints ? $"{lastTime:0.00} s  {label} · 间隙 {s.gapMeters*100:0.0} cm · 权重 {s.weight:0.00}"
                : $"{lastTime:0.00} s  {label}");
            if(s.hasPoints)GUILayout.Label("青点 · 手脚　  金十字 · 目标");
        }

        void DrawContactReaction(CastContactClip clip)
        {
            clip.reactOnTouch=GUILayout.Toggle(clip.reactOnTouch,"触及时受击");
            if(!clip.reactOnTouch)return;
            bool custom=GUILayout.Toggle(clip.customReactionBeat,"自定受击拍点");
            if(custom!=clip.customReactionBeat)
            {
                if(custom)clip.reactionBeatOffset=clip.ReactionBeat-clip.start;
                clip.customReactionBeat=custom;reactionOffsetText=Meter(clip.reactionBeatOffset);
            }
            if(custom)
            {
                GUILayout.BeginHorizontal();GUILayout.Label("距段首（秒）");
                reactionOffsetText=GUILayout.TextField(reactionOffsetText,GUILayout.Width(72));
                if(GUILayout.Button("应用拍点"))
                {
                    if(ReadNumber(reactionOffsetText,clip.reactionBeatOffset,out float offset) && offset>=0 && offset<=clip.end-clip.start)
                        clip.reactionBeatOffset=offset;
                    else contactNotice="拍点须落在这段接触时间内。";
                }
                GUILayout.EndHorizontal();
            }
            GUILayout.Label($"受击判定拍点　{clip.ReactionBeat:0.00} s");
        }

        void DrawContactTarget(CastActorData actor,CastContactClip clip)
        {
            int kind=GUILayout.Toolbar((int)clip.targetKind,TargetNames);
            var partners=performers.Where(p=>p.Id!=actor.id).ToArray();
            var placements=ContactMap?.Data?.placements;
            if(kind!=(int)clip.targetKind)
            {
                var current=TryContactSample(actor.id,clip.id,out var s)&&s.hasPoints ? s.source : byId[actor.id].Root.position;
                clip.targetKind=(CastContactTarget)kind;
                clip.targetId=clip.targetKind==CastContactTarget.Actor ?
                    (partners.FirstOrDefault(p=>p.Id==actor.targetId)??partners.FirstOrDefault())?.Id :
                    clip.targetKind==CastContactTarget.Placement ? placements?.FirstOrDefault()?.id : null;
                ResetContactPoint(actor,clip);
                if(clip.targetKind==CastContactTarget.Stage)clip.localPoint=stage.InverseTransformPoint(current);
                ReadContactDraft(clip);
            }

            if(clip.targetKind==CastContactTarget.Actor)
            {
                if(partners.Length==0){GUILayout.Label("先添加一位对戏演员。");return;}
                int before=Array.FindIndex(partners,p=>p.Id==clip.targetId);
                int choice=GUILayout.SelectionGrid(before,partners.Select(p=>p.Label).ToArray(),Math.Min(3,partners.Length));
                if(choice>=0 && choice!=before){clip.targetId=partners[choice].Id;ResetContactPoint(actor,clip);}
                int bone=Array.IndexOf(ContactBones,clip.targetBone);
                string name=bone<0 ? clip.targetBone.ToString() : BoneNames[bone];
                showBones=GUILayout.Toggle(showBones,"接触部位 · "+name+(clip.HasSurface?" · 蒙皮表面":""),GUI.skin.button);
                if(showBones)
                {
                    int chosen=GUILayout.SelectionGrid(bone,BoneNames,4);
                    if(chosen>=0 && chosen!=bone){clip.targetBone=ContactBones[chosen];ResetContactPoint(actor,clip);showBones=false;}
                    if(clip.HasSurface && GUILayout.Button("改用部位锚点"))
                    {clip.surface=null;clip.localPoint=Vector3.zero;ReadContactDraft(clip);}
                }
            }
            else if(clip.targetKind==CastContactTarget.Placement)
            {
                if(placements==null || placements.Count==0){GUILayout.Label("先在「地图 → 放物件」添加摆件。");return;}
                int before=placements.FindIndex(p=>p.id==clip.targetId);
                int choice=GUILayout.SelectionGrid(before,placements.Select((p,i)=>$"{i+1} · {p.assetId}").ToArray(),Math.Min(3,placements.Count));
                if(choice>=0 && choice!=before){clip.targetId=placements[choice].id;ResetContactPoint(actor,clip);}
            }
            string action=clip.targetKind==CastContactTarget.Stage ? "在视口点地面" : "在视口点目标表面";
            if(GUILayout.Button(pickingContact?"取消点选":action))
            {pickingContact=!pickingContact;contactNotice=pickingContact ? action+"，Esc 取消。" : "";}
        }

        void ResetContactPoint(CastActorData actor,CastContactClip clip)
        {
            clip.surface=null;clip.localPoint=Vector3.zero;pickingContact=false;contactNotice="";
            if(clip.targetKind==CastContactTarget.Actor && !string.IsNullOrEmpty(clip.targetId) &&
                clip.targetBone!=HumanBodyBones.LeftHand && clip.targetBone!=HumanBodyBones.RightHand &&
                clip.targetBone!=HumanBodyBones.LeftFoot && clip.targetBone!=HumanBodyBones.RightFoot)
                BindContactToBoneSurface(actor.id,clip);
            ReadContactDraft(clip);
        }

        // 未编辑的框沿用完整浮点值，输入只在点应用时提交。
        static bool ReadNumber(string text,float current,out float value)
        {
            value=current;
            return text==Meter(current) || float.TryParse(text,NumberStyles.Float,CultureInfo.InvariantCulture,out value)
                && !float.IsNaN(value) && !float.IsInfinity(value);
        }

        static void Pair(string label,string[] fields,int index)
        {
            GUILayout.BeginHorizontal();GUILayout.Label(label,GUILayout.Width(122));
            fields[index]=GUILayout.TextField(fields[index]);fields[index+1]=GUILayout.TextField(fields[index+1]);
            GUILayout.EndHorizontal();
        }

        void DrawContactTimes(CastContactClip clip)
        {
            Pair("起 / 止  s",contactTimeText,0);
            Pair("渐入 / 渐出  s",contactTimeText,2);
            GUILayout.BeginHorizontal();
            if(GUILayout.Button("此帧为起点"))contactTimeText[0]=Meter(lastTime);
            if(GUILayout.Button("此帧为止点"))contactTimeText[1]=Meter(lastTime);
            if(GUILayout.Button("应用时间"))
            {
                if(ReadNumber(contactTimeText[0],clip.start,out float start) && ReadNumber(contactTimeText[1],clip.end,out float end)
                    && ReadNumber(contactTimeText[2],clip.fadeIn,out float enter) && ReadNumber(contactTimeText[3],clip.fadeOut,out float exit)
                    && start>=0 && end>start && end<=contactMovieLength+.0005f && enter>=0 && exit>=0 && enter<=end-start && exit<=end-start)
                {
                    clip.start=start;clip.end=Mathf.Min(end,contactMovieLength);clip.fadeIn=enter;clip.fadeOut=exit;
                    ReadContactDraft(clip);contactNotice="已应用接触时间。";
                }
                else contactNotice="结束须晚于开始，并在作品内。渐入、渐出各自不超过片段时长。";
            }
            GUILayout.EndHorizontal();
        }

        void DrawContactOffset(CastContactClip clip)
        {
            string label=clip.targetKind==CastContactTarget.Stage ? "现场坐标（米）" : "目标局部偏移（米）";
            showContactOffset=GUILayout.Toggle(showContactOffset,label,GUI.skin.button);
            if(!showContactOffset)return;
            GUILayout.BeginHorizontal();
            for(int i=0;i<3;i++)
            {GUILayout.Label(AxisNames[i],GUILayout.Width(16));contactOffsetText[i]=GUILayout.TextField(contactOffsetText[i]);}
            GUILayout.EndHorizontal();
            if(GUILayout.Button("应用坐标"))
            {
                Vector3 offset=clip.localPoint;
                for(int i=0;i<3;i++)
                {
                    if(!ReadNumber(contactOffsetText[i],offset[i],out var value)){contactNotice="三个坐标均以米填写。";return;}
                    offset[i]=value;
                }
                clip.localPoint=offset;ReadContactDraft(clip);contactNotice="已更新接触位置。";
            }
        }

        void DrawContactViewport(Rect rect,Camera cam,CastActorData actor)
        {
            var clip=SelectedContact(actor);
            if(clip==null)return;
            var e=Event.current;
            if(pickingContact && e.type==EventType.KeyDown && e.keyCode==KeyCode.Escape)
            {pickingContact=false;contactNotice="";e.Use();return;}
            if(pickingContact && GUI.enabled && e.type==EventType.MouseDown && e.button==0 && rect.Contains(e.mousePosition))
            {
                var p=e.mousePosition-rect.position;
                var ray=cam.ViewportPointToRay(new Vector3(p.x/rect.width,1f-p.y/rect.height,0));
                if(TryPlaceContact(actor.id,clip,ray)){ReadContactDraft(clip);pickingContact=false;contactNotice="已定位。";}
                else contactNotice="没有点中选定的目标，可转动镜头再点。";
                e.Use();
            }
            if(e.type!=EventType.Repaint || !TryContactSample(actor.id,clip.id,out var s) || !s.hasPoints)return;
            var a=cam.WorldToViewportPoint(s.source);var b=cam.WorldToViewportPoint(s.target);
            if(a.z<=cam.nearClipPlane || b.z<=cam.nearClipPlane)return;
            Vector2 ScreenPoint(Vector3 p)=>new Vector2(rect.width*p.x,rect.height*(1-p.y));
            var from=ScreenPoint(a);var to=ScreenPoint(b);
            GUI.BeginGroup(rect);
            Color old=GUI.color;
            GUI.color=TargetTint;Line(from,to);
            GUI.DrawTexture(new Rect(to.x-8,to.y-1,16,3),Texture2D.whiteTexture);
            GUI.DrawTexture(new Rect(to.x-1,to.y-8,3,16),Texture2D.whiteTexture);
            GUI.color=EndpointTint;GUI.DrawTexture(new Rect(from.x-3,from.y-3,6,6),Texture2D.whiteTexture);
            GUI.color=old;GUI.EndGroup();
        }

        public void DrawContactTimeline(Rect strip,float duration,Action<float> seek=null)
        {
            if(!editContacts || performers.Count==0 || duration<=0)return;
            var clips=performers[selected].Actor.contacts;
            if(clips==null || clips.Count==0)return;
            foreach(var clip in clips)
            {
                float x0=strip.x+strip.width*Mathf.Clamp01(clip.start/duration);
                float x1=strip.x+strip.width*Mathf.Clamp01(clip.end/duration);
                bool active=clip.id==contactId;
                var bar=new Rect(x0,strip.y+(active?0:3),Mathf.Max(1,x1-x0),active?strip.height:2);
                if(Event.current.type==EventType.Repaint)
                {
                    Color old=GUI.color;GUI.color=active?TargetTint:EndpointTint;
                    GUI.DrawTexture(bar,Texture2D.whiteTexture);GUI.color=old;
                    if(clip.reactOnTouch && clip.targetKind==CastContactTarget.Actor)
                    {
                        float beatX=strip.x+strip.width*Mathf.Clamp01(clip.ReactionBeat/duration);
                        GUI.DrawTexture(new Rect(beatX-1,strip.y-2,2,strip.height+4),Texture2D.whiteTexture);
                    }
                }
            }
            var e=Event.current;
            if(e.type!=EventType.MouseDown || e.button!=0 || !GUI.enabled || !strip.Contains(e.mousePosition))return;
            float seconds=Mathf.Clamp01((e.mousePosition.x-strip.x)/strip.width)*duration;
            var picked=clips.Find(c=>seconds>=c.start && seconds<=c.end);
            if(picked==null)return;
            ChooseContact(picked);seek?.Invoke(seconds);e.Use();
        }
    }
}
