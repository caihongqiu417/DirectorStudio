using UnityEngine;

public sealed partial class DirectorWorkbench
{
    bool m_PhysicsGuides=true,m_PhysicsStale;
    float m_CheckPhysicsAt;
    StageProp m_CheckedProp;
    PropPhysicsBake m_CheckedBake;
    void PropPhysicsInspector(DirectorDeskColumn c,StageProp p)
    {
        Section(c,"道具物理");
        var s=p.physics;
        if(s==null||!s.enabled){
            if(B(c.Row(),"启用道具物理"))Commit("启用道具物理",()=>{
                if(p.physics==null||p.physics.mass<=0)p.physics=new PropPhysicsSettings{start=Frame,end=Mathf.Min(Last,Frame+3*P.fps)};
                p.physics.enabled=true;
            });
            return;
        }
        PropHandoff release=null;
        foreach(var h in P.handoffs)if(h.prop==p.id && h.carryEnd>=2 &&
                (release==null || Mathf.Abs(Frame-h.carryEnd)<Mathf.Abs(Frame-release.carryEnd)))release=h;
        if(release!=null && B(c.Row(28),"从交接第 "+release.carryEnd+" 帧取松手姿态"))
            m_App.TakeHandoffRelease(p,release);
        var shape=c.Row();if(B(Part(shape,0,2),"箱形",!s.sphere)&&s.sphere)Commit("使用箱形碰撞",()=>s.sphere=false);
        if(B(Part(shape,1,2),"球形",s.sphere)&&!s.sphere)Commit("使用球形碰撞",()=>s.sphere=true);
        if(m_App.PropGuide(p,out var bounds,out _))
            Small(c,s.sphere?"外接球半径 "+PropPhysics.Radius(bounds).ToString("0.###")+" m":
                string.Format("箱体 {0:0.##} × {1:0.##} × {2:0.##} m",bounds.size.x,bounds.size.y,bounds.size.z));
        if(B(c.Row(26),m_PhysicsGuides?"碰撞范围 · 已显示":"显示碰撞范围",m_PhysicsGuides))m_PhysicsGuides=!m_PhysicsGuides;
        var r=c.Row(45);Int(Part(r,0,2),"physIn","起始帧",s.start);Int(Part(r,1,2),"physOut","结束帧（含）",s.end);
        r=c.Row(45);Num(Part(r,0,2),"physMass","质量（kg）",s.mass);Num(Part(r,1,2),"physGround","地面高（m）",s.groundY);
        Vector(c,"physV","初速度（m/s · 世界坐标）",s.velocity);
        r=c.Row(45);Num(Part(r,0,2),"physRadius","演员半径（m）",s.actorRadius);Num(Part(r,1,2),"physHeight","演员身高（m）",s.actorHeight);
        Apply(c,"保存物理参数",()=>{
            s.start=I("physIn",s.start,0,Last);s.end=I("physOut",s.end,s.start,Last);
            s.mass=F("physMass",s.mass,.001f,1000000);s.groundY=F("physGround",s.groundY);
            s.actorRadius=F("physRadius",s.actorRadius,.01f,10);s.actorHeight=F("physHeight",s.actorHeight,2*s.actorRadius,30);
            s.velocity=ReadVector("physV",s.velocity);m_CheckPhysicsAt=0;
        });
        Small(c,"演员沿走位、其他道具沿变换轨运动。");
        Small(c,"自由刚体使用烘焙起始帧的尺寸。");
        Small(c,"静态网格保留空隙；不可读网格用包围盒");
        var b=p.bake;bool baked=b!=null&&b.poses!=null&&b.poses.Length>0;
        if(baked){
            if(Time.unscaledTime>=m_CheckPhysicsAt||m_CheckedProp!=p||m_CheckedBake!=b){
                m_CheckedProp=p;m_CheckedBake=b;m_CheckPhysicsAt=Time.unscaledTime+.5f;
                m_PhysicsStale=PropPhysics.Input(P,p)!=b.input;
            }
            Small(c,m_PhysicsStale?"输入已变 · 仍播放旧烘焙":"已烘焙 "+b.poses.Length+" 帧 · 每帧 "+b.substeps+" 子步");
        }
        if(m_App.BakingProp){
            Small(c,"正在计算 "+m_App.PhysicsProgress);
            if(B(c.Row(),"取消烘焙"))m_App.CancelPropBake();
        }else if(B(c.Row(),baked?"重新烘焙":"烘焙道具运动",false,true)){
            if(m_Drafts.Count!=0)Remember("请先保存改动的参数。");else m_App.BakeProp(p);
        }
        if(baked&&b.hits!=null){
            var sparks=s.sparks;
            bool show=sparks!=null && sparks.enabled;
            if(B(c.Row(28),show?"碰撞火星 · 已开启":"碰撞火星 · 已关闭",show))Commit("切换碰撞火星",()=>{
                if(s.sparks==null)s.sparks=new ImpactSparkSettings();s.sparks.enabled=!show;
            });
            if(show){
                if(b.hits.Exists(hit=>hit.normal.sqrMagnitude<.5f))Small(c,"旧接点缺少法向和速度，请重新烘焙。");
                var sr=c.Row(45);Int(Part(sr,0,2),"sparkCount","每次碰撞颗数",sparks.count);
                Num(Part(sr,1,2),"sparkLife","最长寿命（秒）",sparks.lifetime);
                sr=c.Row(45);Num(Part(sr,0,2),"sparkGain","喷射速度倍率",sparks.speedScale);
                Num(Part(sr,1,2),"sparkMin","触发速度（m/s）",sparks.minSpeed);
                Apply(c,"应用火星参数",()=>{sparks.count=I("sparkCount",sparks.count,1,128);sparks.lifetime=F("sparkLife",sparks.lifetime,.02f,5);
                    sparks.speedScale=F("sparkGain",sparks.speedScale,0,8);sparks.minSpeed=F("sparkMin",sparks.minSpeed,0,100);});
            }
            Small(c,"首次接触事件  "+b.hits.Count);
            foreach(var hit in b.hits){
                string id=hit.other;string label=id=="ground"?"地面":id.StartsWith("actor:")?P.actors.Find(a=>a.id==id.Substring(6))?.name:
                    id.StartsWith("prop:")?P.props.Find(o=>o.id==id.Substring(5))?.name:id;
                string evidence=show && hit.normal.sqrMagnitude>.5f?"  "+hit.relativeSpeed.ToString("0.##")+" m/s":"";
                if(B(c.Row(23,2),hit.frame+" f　"+(label??"已移除对象")+evidence))m_App.Seek(hit.frame);
            }
        }
        if(B(c.Row(24),"停用物理 · 保留烘焙"))Commit("停用道具物理",()=>s.enabled=false);
    }
    void DrawPropPhysicsGuides()
    {
        if(!m_PhysicsGuides||m_View!=View.Prop||Prop?.physics==null||!Prop.physics.enabled||Cam==null||Event.current.type!=EventType.Repaint||m_ShowTrace)return;
        var p=Prop;var cfg=p.physics;
        if(!m_App.PropGuide(p,out var box,out var root))return;
        var rot=root.rotation;var center=root.position+rot*box.center;
        {
            bool Clip(float origin,float delta,float low,float high,ref float t0,ref float t1){
                if(Mathf.Abs(delta)<.0001f)return origin>=low&&origin<=high;
                float a=(low-origin)/delta,b=(high-origin)/delta;
                t0=Mathf.Max(t0,Mathf.Min(a,b));t1=Mathf.Min(t1,Mathf.Max(a,b));return t1>=t0;
            }
            void Line(Vector3 a,Vector3 b,Color tint){
                var u=Cam.WorldToViewportPoint(a);var v=Cam.WorldToViewportPoint(b);if(u.z<Cam.nearClipPlane||v.z<Cam.nearClipPlane)return;
                var x=new Vector2(m_Film.x+u.x*m_Film.width,m_Film.y+(1-u.y)*m_Film.height);
                var d=new Vector2((v.x-u.x)*m_Film.width,(u.y-v.y)*m_Film.height);
                float t0=0,t1=1;
                if(!Clip(x.x,d.x,m_Film.x,m_Film.xMax,ref t0,ref t1)||!Clip(x.y,d.y,m_Film.y,m_Film.yMax,ref t0,ref t1))return;
                var matrix=GUI.matrix;var origin=x+d*t0;
                GUI.matrix=matrix*Matrix4x4.TRS(origin,Quaternion.Euler(0,0,Mathf.Atan2(d.y,d.x)*Mathf.Rad2Deg),Vector3.one);
                Fill(new Rect(0,-.7f,d.magnitude*(t1-t0),1.4f),tint);GUI.matrix=matrix;
            }
            void Arc(Vector3 pos,Vector3 x,Vector3 y,float r,float start,float end,Color color){
                var prev=pos+r*(x*Mathf.Cos(start)+y*Mathf.Sin(start));
                for(int i=1;i<=20;i++){float a=Mathf.Lerp(start,end,i/20f);
                    var next=pos+r*(x*Mathf.Cos(a)+y*Mathf.Sin(a));Line(prev,next,color);prev=next;}
            }
            var tint=DirectorWorkbenchSkin.Gold;
            if(cfg.sphere){
                var r=PropPhysics.Radius(box);
                Arc(center,Vector3.right,Vector3.forward,r,0,2*Mathf.PI,tint);
                Arc(center,Vector3.right,Vector3.up,r,0,2*Mathf.PI,tint);
                Arc(center,Vector3.forward,Vector3.up,r,0,2*Mathf.PI,tint);
            }else{
                Vector3 Corner(int i)=>center+rot*Vector3.Scale(box.extents,new Vector3((i&1)==0?-1:1,(i&2)==0?-1:1,(i&4)==0?-1:1));
                for(int i=0;i<8;i++)for(int bit=1;bit<=4;bit*=2)if((i&bit)==0)Line(Corner(i),Corner(i|bit),tint);
            }
            foreach(var a in P.actors){
                StagePlayback.Route(a,Frame,out var foot,out _);StageTerrainGrid.Ground(P.StageAt(Frame),a.terrainFollow,ref foot);float r=cfg.actorRadius;
                var bottom=foot+Vector3.up*r;var top=foot+Vector3.up*(cfg.actorHeight-r);var skin=DirectorWorkbenchSkin.Accent;
                Arc(bottom,Vector3.right,Vector3.forward,r,0,2*Mathf.PI,skin);Arc(top,Vector3.right,Vector3.forward,r,0,2*Mathf.PI,skin);
                foreach(var axis in new[]{Vector3.right,Vector3.forward}){
                    Arc(top,axis,Vector3.up,r,0,Mathf.PI,skin);Arc(bottom,axis,Vector3.down,r,0,Mathf.PI,skin);
                    Line(bottom+axis*r,top+axis*r,skin);Line(bottom-axis*r,top-axis*r,skin);
                }
            }
        }
    }
}
