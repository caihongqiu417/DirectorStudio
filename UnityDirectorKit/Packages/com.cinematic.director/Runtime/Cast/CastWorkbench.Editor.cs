using System;
using System.Globalization;
using System.Linq;
using UnityEngine;

namespace CinematicDirector
{
    public sealed partial class CastWorkbench
    {
        int selected, allyCount=1, enemyCount=3, routeIndex=-1, cueIndex;
        float radius=4.5f, stagger=.42f;
        bool placePoint, showRoute=true, showFormation;
        CastActorData heightActor;
        int heightPoint;
        float shownHeight;
        string heightText;
        static readonly CastMotion[] cueMotions = {CastMotion.Strike,CastMotion.Sweep,CastMotion.Cast,CastMotion.Dodge,CastMotion.Block,CastMotion.Hit};
        static readonly string[] cueLabels = {"挥击","横扫","施法","闪身","格挡","受击"};

        public void DrawEditor()
        {
            if (styles.Count==0) { GUILayout.Label("请先注册角色外观。"); return; }
            if (GUILayout.Button("添加演员")) AddFromPanel();
            showFormation = GUILayout.Toggle(showFormation, "编排多人交手", GUI.skin.button);
            if (showFormation)
            {
                allyCount = Count("第一组", allyCount);
                enemyCount = Count("第二组", enemyCount);
                radius = Slider("展开半径", radius, 2f, 9f, "米");
                stagger = Slider("每组错开", stagger, 0f, 1.5f, "秒");
                if (GUILayout.Button(performers.Count == 0 ? "创建阵容" : "按此阵容重排走位"))
                {
                    GenerateFormation(allyCount, enemyCount, radius, stagger);
                    SelectActor(0);
                }
            }
            if (performers.Count == 0) return;

            var names=performers.Select(p => (p.Id == Data.heroId ? "★ " : "") + p.Label).ToArray();
            int next=GUILayout.SelectionGrid(selected,names,Mathf.Min(3,names.Length));
            if (next!=selected) SelectActor(next);
            var performer=performers[selected];
            var actor=performer.Actor;

            GUILayout.BeginHorizontal();
            bool nextContacts=GUILayout.Toggle(editContacts,"手脚接触",GUI.skin.button);
            if (nextContacts && !editContacts) editGait=false;
            editContacts=nextContacts;
            bool nextGait=GUILayout.Toggle(editGait,"步态与步幅",GUI.skin.button);
            if (nextGait && !editGait) editContacts=false;
            editGait=nextGait;
            GUILayout.EndHorizontal();
            if(editContacts)
            {
                placePoint=false;
                DrawContacts(actor);
                return;
            }
            pickingContact=false;
            if (editGait)
            {
                placePoint=false;
                DrawGait(performer);
                return;
            }

            GUILayout.BeginHorizontal();
            GUILayout.Label("演员", GUILayout.Width(40));
            actor.label=GUILayout.TextField(actor.label);
            if (GUILayout.Button("设为主角")) Data.heroId=actor.id;
            GUILayout.EndHorizontal();
            if (GUILayout.Button("移除选中演员"))
            {
                RemoveActor(actor.id);
                SelectActor(Mathf.Max(0,Mathf.Min(selected,performers.Count-1)));
                return;
            }
            int style = Mathf.Max(0, styles.IndexOf(actor.appearance));
            int newStyle = GUILayout.SelectionGrid(style, styles.Select(id => rigs[id].label).ToArray(), 3);
            if (newStyle != style) { actor.appearance=styles[newStyle]; Rebuild(Data); }
            var partners = Data.actors.Where(a => a.id != actor.id).ToList();
            if (partners.Count > 0)
            {
                int target = partners.FindIndex(a=>a.id==actor.targetId);
                if (GUILayout.Button("面向　" + (target < 0 ? "自由朝向" : partners[target].label)))
                    actor.targetId=target+1<partners.Count ? partners[target+1].id : null;
            }

            GUILayout.Space(6);
            showRoute=GUILayout.Toggle(showRoute,"显示走位线");
            int count=actor.route.Count;
            routeIndex=Mathf.Clamp(routeIndex,-1,count-1);
            GUILayout.BeginHorizontal();
            if (GUILayout.Button("‹",GUILayout.Width(32))) routeIndex=Mathf.Max(-1,routeIndex-1);
            GUILayout.Label(routeIndex<0 ? "起点" : $"走位点 {routeIndex+1}/{count}");
            if (GUILayout.Button("›",GUILayout.Width(32))) routeIndex=Mathf.Min(count-1,routeIndex+1);
            GUILayout.EndHorizontal();
            DrawHeight(actor);
            var anchor=RouteAnchor(actor,routeIndex);
            if(anchor.IsBound)
            {
                GUILayout.Label("此点跟随 "+anchor.SourceName(RouteMap));
                if(GUILayout.Button("解绑，保留舞台位置")) UnbindRoutePointReference(actor.id,routeIndex);
            }
            if(!string.IsNullOrEmpty(RouteMap?.referenceImageHash) && anchor.sourceId!=RouteMap.referenceImageHash)
                if(GUILayout.Button("此点跟随当前原图")) BindRoutePointToReference(actor.id,routeIndex,RouteMap.referenceImageHash);
            if (routeIndex>=0)
            {
                var key=actor.route[routeIndex];
                float min=TimeOf(actor,routeIndex-1)+.05f;
                float max=routeIndex+1<count ? TimeOf(actor,routeIndex+1)-.05f : Mathf.Max(15f,key.seconds+1f);
                key.seconds=Slider("到达",key.seconds,min,Mathf.Max(min,max),"秒");
            }
            GUILayout.BeginHorizontal();
            if (GUILayout.Button(placePoint ? "取消定位" : "在场景定位")) { placePoint=!placePoint; showRoute=true; }
            if (GUILayout.Button("加走位点"))
            {
                Vector3 p=Point(actor,count-1);
                actor.route.Add(new CastWaypoint{seconds=TimeOf(actor,count-1)+1.2f,position=p});
                routeIndex=count; placePoint=true; showRoute=true;
            }
            if (routeIndex>=0 && GUILayout.Button("删点")) { actor.route.RemoveAt(routeIndex); routeIndex--; }
            GUILayout.EndHorizontal();
            if (placePoint) GUILayout.Label("点场景地面放置当前点，Esc 取消。");

            GUILayout.Space(6);
            GUILayout.BeginHorizontal();
            GUILayout.Label("表演段落");
            if (GUILayout.Button("在播放头新增"))
            {
                actor.cues.Add(new CastCue {seconds=lastTime, duration=1f, motion=CastMotion.Strike});
                cueIndex=actor.cues.Count-1;
            }
            GUILayout.EndHorizontal();
            if (actor.cues.Count==0) return;
            cueIndex=Mathf.Clamp(cueIndex,0,actor.cues.Count-1);
            cueIndex=GUILayout.SelectionGrid(cueIndex,actor.cues.Select(c=>$"{MotionLabel(c.motion)} {c.seconds:0.0}s").ToArray(),3);
            var cue=actor.cues[cueIndex];
            int option=Array.IndexOf(cueMotions,cue.motion);
            int chosen=GUILayout.SelectionGrid(option,cueLabels,3);
            if (chosen>=0 && chosen!=option) cue.motion=cueMotions[chosen];
            cue.seconds=Slider("开始",cue.seconds,0f,Mathf.Max(15f,cue.seconds+1f),"秒");
            cue.duration=Slider("时长",cue.duration,.2f,4f,"秒");
            cue.reactOnContact=GUILayout.Toggle(cue.reactOnContact,"按站位范围触发受击");
            if (cue.reactOnContact)
            {
                GUILayout.Label("按手脚实际触点判定可在「手脚接触」中设置。");
                cue.contactPhase=Slider("接触进度",cue.contactPhase,0f,1f,"");
                cue.reach=Slider("接触距离",cue.reach,.2f,5f,"米");
            }
            if (GUILayout.Button("删除这个表演段")) actor.cues.RemoveAt(cueIndex);
        }

        static string MotionLabel(CastMotion motion)
        {
            int i=Array.IndexOf(cueMotions,motion);
            return i>=0 ? cueLabels[i] : motion.ToString();
        }

        void DrawHeight(CastActorData actor)
        {
            actor.absoluteHeight=GUILayout.Toolbar(actor.absoluteHeight?1:0,new[]{"跟随地面","按场景高度"})==1;
            var point=Point(actor,routeIndex);
            if(heightActor!=actor || heightPoint!=routeIndex || point.y!=shownHeight)
            {
                heightActor=actor;
                heightPoint=routeIndex;
                shownHeight=point.y;
                heightText=point.y.ToString("0.###",CultureInfo.InvariantCulture);
            }
            GUILayout.BeginHorizontal();
            GUILayout.Label(actor.absoluteHeight?"场景高度 (米)":"离地偏移 (米)");
            heightText=GUILayout.TextField(heightText,GUILayout.Width(66));
            bool valid=float.TryParse(heightText,NumberStyles.Float,CultureInfo.InvariantCulture,out float value)
                       && !float.IsNaN(value) && !float.IsInfinity(value);
            bool enabled=GUI.enabled;
            GUI.enabled=enabled && valid && value!=point.y;
            if(GUILayout.Button("应用"))
            {
                point.y=value;
                WritePoint(actor,routeIndex,point);
            }
            GUI.enabled=enabled;
            GUILayout.EndHorizontal();
        }

        void AddFromPanel()
        {
            int count=Data.actors.Count;
            var start=new Vector3((count%3)*1.8f,0,(count/3)*1.8f);
            AddActor(CastActorData.Ungrouped,styles[count%styles.Count],start);
            SelectActor(performers.Count-1);
        }

        void SelectActor(int index)
        {
            selected=index; routeIndex=-1; cueIndex=0; placePoint=false;
            pickingContact=false;contactNotice="";
        }

        static int Count(string label,int count)
        {
            GUILayout.BeginHorizontal();
            GUILayout.Label(label+"　"+count+" 人");
            if (GUILayout.Button("−",GUILayout.Width(36))) count=Mathf.Max(1,count-1);
            if (GUILayout.Button("+",GUILayout.Width(36))) count=Mathf.Min(12,count+1);
            GUILayout.EndHorizontal();
            return count;
        }

        static float Slider(string label,float value,float min,float max,string unit)
        {
            GUILayout.BeginHorizontal();
            GUILayout.Label(label,GUILayout.Width(70));
            value=GUILayout.HorizontalSlider(value,min,max);
            GUILayout.Label(value.ToString("0.00")+unit,GUILayout.Width(64));
            GUILayout.EndHorizontal();
            return value;
        }

        public void DrawViewport(Rect rect, Camera cam)
        {
            if (performers.Count==0 || !cam || rect.width<1f || rect.height<1f) return;
            Event e=Event.current;
            var actor=performers[selected].Actor;
            if(editContacts)
            {
                DrawContactViewport(rect,cam,actor);
                return;
            }
            if (placePoint && e.type==EventType.KeyDown && e.keyCode==KeyCode.Escape)
            {
                placePoint=false; e.Use(); return;
            }
            if (!showRoute && !placePoint) return;
            GUI.BeginGroup(rect);
            var view=new Rect(0f,0f,rect.width,rect.height);
            if (placePoint && e.type==EventType.MouseDown && e.button==0 && view.Contains(e.mousePosition))
            {
                Ray ray=cam.ViewportPointToRay(new Vector3(e.mousePosition.x/view.width,1f-e.mousePosition.y/view.height,0));
                if (GroundPoint(ray,out Vector3 point))
                {
                    point.y=Point(actor,routeIndex).y;
                    if(MoveRoutePoint(actor.id,routeIndex,point)) placePoint=false;
                    e.Use();
                }
            }
            Color old=GUI.color;
            GUI.color=new Color(.39f,.94f,.9f);
            Vector3 previous=Project(actor,Point(actor,-1),cam,view);
            for (int i=-1;i<actor.route.Count;i++)
            {
                Vector3 current=Project(actor,Point(actor,i),cam,view);
                if (i>=0 && e.type==EventType.Repaint)
                {
                    float t0=TimeOf(actor,i-1), t1=TimeOf(actor,i);
                    for (int k=1;k<=8;k++)
                    {
                        var pos=RouteAt(actor,Mathf.Lerp(t0,t1,k/8f),out _,out _);
                        var p=Project(actor,pos,cam,view);
                        if (previous.z>0 && p.z>0) Line(previous,p);
                        previous=p;
                    }
                }
                if (current.z<=0f) continue;
                string label=i<0 ? "起" : (i+1).ToString();
                if (GUI.Button(new Rect(current.x-12,current.y-12,24,24),label)) routeIndex=i;
            }
            GUI.color=old;
            GUI.EndGroup();
        }

        Vector3 Project(CastActorData actor,Vector3 local,Camera cam,Rect rect)
        {
            var world=RootPosition(actor,local);
            var uv=cam.WorldToViewportPoint(world+Vector3.up*.05f);
            return new Vector3(uv.x*rect.width,(1f-uv.y)*rect.height,uv.z);
        }

        static void Line(Vector2 a,Vector2 b)
        {
            var delta=b-a;
            var matrix=GUI.matrix;
            GUIUtility.RotateAroundPivot(Mathf.Atan2(delta.y,delta.x)*Mathf.Rad2Deg,a);
            GUI.DrawTexture(new Rect(a.x,a.y,delta.magnitude,2f),Texture2D.whiteTexture);
            GUI.matrix=matrix;
        }

        bool GroundPoint(Ray ray,out Vector3 local)
        {
            if(GroundSurface!=null)
            {
                bool found=GroundSurface.TryPick(ray,out var support);
                local=found ? stage.InverseTransformPoint(support.point) : default;
                return found;
            }
            float Height(Vector3 p) => ground!=null ? ground(p) : stage.position.y;
            // 与动画采样使用同一地形查询，既能编辑有碰撞的地图，也能接入只提供高程的宿主。
            float near=0f;
            for (float far=1f;far<=256f;far+=1f)
            {
                var p=ray.GetPoint(far);
                if (p.y>Height(p)) { near=far; continue; }
                float hi=far;
                for (int i=0;i<9;i++)
                {
                    float mid=(near+hi)*.5f; var hit=ray.GetPoint(mid);
                    if (hit.y>Height(hit)) near=mid; else hi=mid;
                }
                local=stage.InverseTransformPoint(ray.GetPoint(hi)); local.y=0f;
                return true;
            }
            local=default; return false;
        }
    }
}
