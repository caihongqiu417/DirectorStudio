using System;
using System.Collections.Generic;
using UnityEngine;
using UnityEngine.Rendering;

/* 对战的可见反馈：火星、闪光、冲击环、尘土、地裂、刀光、飞行体和给角色打光的瞬时灯。
   只读片场给出的命中事件和当前作品帧，每帧按年龄重算，不保留模拟状态。 */
public sealed class FightEffects : MonoBehaviour
{
    const int Glow=0,Streak=1,Ring=2,Flare=3,Puff=4,Shard=5,Crack=6,Disc=7;
    sealed class Sheet
    {
        readonly List<Vector3> vertices=new List<Vector3>();
        readonly List<Vector2> uv=new List<Vector2>();
        readonly List<Vector4> colors=new List<Vector4>(),shapes=new List<Vector4>();
        readonly List<int> triangles=new List<int>();
        readonly Mesh mesh;readonly MeshRenderer renderer;
        internal Sheet(Transform parent,string name,Material material)
        {
            var go=new GameObject(name);go.transform.SetParent(parent,false);
            mesh=new Mesh{name=name,indexFormat=IndexFormat.UInt32};mesh.MarkDynamic();
            go.AddComponent<MeshFilter>().sharedMesh=mesh;
            renderer=go.AddComponent<MeshRenderer>();renderer.sharedMaterial=material;
            renderer.shadowCastingMode=ShadowCastingMode.Off;renderer.receiveShadows=false;renderer.enabled=false;
        }
        internal void Clear(){vertices.Clear();uv.Clear();colors.Clear();shapes.Clear();triangles.Clear();}
        internal void Quad(Vector3 a,Vector3 b,Vector3 c,Vector3 d,int tile,Vector4 color,float u0=0,float u1=1)
        {
            if(color.w<=.002f)return;
            int i=vertices.Count;vertices.Add(a);vertices.Add(b);vertices.Add(c);vertices.Add(d);
            float x=(tile%4)*.25f,y=(tile/4)*.5f;const float m=.004f;
            float left=x+m+(.25f-2*m)*u0,right=x+m+(.25f-2*m)*u1;
            uv.Add(new Vector2(left,y+m));uv.Add(new Vector2(right,y+m));uv.Add(new Vector2(right,y+.5f-m));uv.Add(new Vector2(left,y+.5f-m));
            for(int k=0;k<4;k++){colors.Add(color);shapes.Add(Vector4.zero);}
            triangles.Add(i);triangles.Add(i+1);triangles.Add(i+2);triangles.Add(i);triangles.Add(i+2);triangles.Add(i+3);
        }
        // 能量着色器用的面：uv 铺满 0–1，shape 是（形状、时间、种子、侵蚀）
        internal void Energy(Vector3 a,Vector3 b,Vector3 c,Vector3 d,Vector4 color,Vector4 shape,float u0=0,float u1=1,float v0=0,float v1=1)
        {
            if(color.w<=.002f)return;
            color.w*=.5f;
            int i=vertices.Count;vertices.Add(a);vertices.Add(b);vertices.Add(c);vertices.Add(d);
            uv.Add(new Vector2(u0,v0));uv.Add(new Vector2(u1,v0));uv.Add(new Vector2(u1,v1));uv.Add(new Vector2(u0,v1));
            for(int k=0;k<4;k++){colors.Add(color);shapes.Add(shape);}
            triangles.Add(i);triangles.Add(i+1);triangles.Add(i+2);triangles.Add(i);triangles.Add(i+2);triangles.Add(i+3);
        }
        internal void Apply()
        {
            mesh.Clear();renderer.enabled=vertices.Count>0;
            if(vertices.Count==0)return;
            mesh.SetVertices(vertices);mesh.SetUVs(0,uv);mesh.SetUVs(1,colors);mesh.SetUVs(2,shapes);mesh.SetTriangles(triangles,0,false);
            mesh.bounds=new Bounds(Vector3.zero,Vector3.one*2000);
        }
        internal void Dispose(){Destroy(mesh);}
    }

    Sheet glow,smoke,energy;
    Texture2D atlas;Material glowMaterial,smokeMaterial,energyMaterial;
    readonly List<Light> lights=new List<Light>();
    int usedLights;
    Vector3 right,up,eye;
    float clock;                                      // 作品时间（秒），能量的流动不受顿帧影响
    float dusk=1;                                     // 烟尘不发光，亮度跟着现场的环境光
    readonly List<Vector3> path=new List<Vector3>(),pathB=new List<Vector3>();

    void Awake()
    {
        atlas=BuildAtlas();
        glowMaterial=new Material(Resources.Load<Shader>("Fight/FightGlow")){mainTexture=atlas};
        smokeMaterial=new Material(Resources.Load<Shader>("Fight/FightSmoke")){mainTexture=atlas};
        energyMaterial=new Material(Resources.Load<Shader>("Fight/FightEnergy"));
        glow=new Sheet(transform,"对战光效",glowMaterial);smoke=new Sheet(transform,"对战烟尘与地裂",smokeMaterial);energy=new Sheet(transform,"对战能量",energyMaterial);
    }
    void OnDestroy()
    {
        glow?.Dispose();smoke?.Dispose();energy?.Dispose();if(energyMaterial)Destroy(energyMaterial);
        if(atlas)Destroy(atlas);if(glowMaterial)Destroy(glowMaterial);if(smokeMaterial)Destroy(smokeMaterial);
    }

    static float Hash(int seed,int i)
    {
        uint h=(uint)(seed*374761393+i*668265263);h=(h^(h>>13))*1274126177u;h^=h>>16;
        return (h&0xFFFFFF)/16777216f;
    }
    static int Seed(string id){int h=17;if(id!=null)foreach(char c in id)h=h*31+c;return h;}

    // 八种形状拼在一张图里：柔光、流线、环、十字星、烟团、碎片、裂纹、实心圆
    static Texture2D BuildAtlas()
    {
        const int cell=128;var tex=new Texture2D(cell*4,cell*2,TextureFormat.RGBA32,true,true);
        var pixels=new Color32[cell*4*cell*2];
        float Noise(float x,float y){
            int xi=Mathf.FloorToInt(x),yi=Mathf.FloorToInt(y);float fx=x-xi,fy=y-yi;fx=fx*fx*(3-2*fx);fy=fy*fy*(3-2*fy);
            float a=Hash(xi,yi),b=Hash(xi+1,yi),c=Hash(xi,yi+1),d=Hash(xi+1,yi+1);
            return Mathf.Lerp(Mathf.Lerp(a,b,fx),Mathf.Lerp(c,d,fx),fy);
        }
        float Step(float a,float b,float x){float t=Mathf.Clamp01((x-a)/(b-a));return t*t*(3-2*t);}
        var crack=new float[cell*cell];
        for(int branch=0;branch<9;branch++){
            float angle=branch*(Mathf.PI*2/9)+Hash(91,branch)*.5f;float x=cell*.5f,y=cell*.5f;float width=2.4f;
            for(int step=0;step<70;step++){
                angle+=(Hash(branch*131+7,step)-.5f)*.75f;x+=Mathf.Cos(angle)*.9f;y+=Mathf.Sin(angle)*.9f;width=Mathf.Max(.6f,width-.028f);
                for(int dy=-3;dy<=3;dy++)for(int dx=-3;dx<=3;dx++){
                    int px=(int)x+dx,py=(int)y+dy;if(px<1||py<1||px>=cell-1||py>=cell-1)continue;
                    float dist=Mathf.Sqrt(dx*dx+dy*dy);crack[py*cell+px]=Mathf.Max(crack[py*cell+px],Mathf.Clamp01(width-dist)*(1-step/78f));
                }
            }
        }
        for(int tile=0;tile<8;tile++)for(int py=0;py<cell;py++)for(int px=0;px<cell;px++){
            float x=(px+.5f)/cell*2-1,y=(py+.5f)/cell*2-1,r=Mathf.Sqrt(x*x+y*y),v=0;
            float edge=1-Step(.82f,1,Mathf.Max(Mathf.Abs(x),Mathf.Abs(y)));
            switch(tile){
                case Glow:v=Mathf.Exp(-r*r*5.5f)*(1-Step(.55f,1,r));break;
                case Streak:v=Mathf.Exp(-y*y*26)*Mathf.Pow(Mathf.Clamp01(1-Mathf.Abs(x)),.8f);break;
                case Ring:{float d=(r-.74f)/.075f;v=Mathf.Exp(-d*d);break;}
                case Flare:v=Mathf.Max(Mathf.Exp(-Mathf.Abs(x)*3.2f)*Mathf.Exp(-y*y*520),Mathf.Exp(-Mathf.Abs(y)*3.2f)*Mathf.Exp(-x*x*520))+Mathf.Exp(-r*r*40)*.8f;break;
                case Puff:v=(1-Step(.15f,.95f,r))*(.45f+.55f*Noise(x*3.1f+9,y*3.1f+4))*(.7f+.3f*Noise(x*7+2,y*7));break;
                case Shard:v=Mathf.Abs(x)*.8f+Mathf.Abs(y)*1.7f<.82f?1:0;break;
                case Crack:v=crack[py*cell+px];break;
                case Disc:v=1-Step(.7f,.95f,r);break;
            }
            byte level=(byte)Mathf.RoundToInt(255*Mathf.Clamp01(v*edge));
            pixels[(tile/4*cell+py)*cell*4+tile%4*cell+px]=new Color32(level,level,level,255);
        }
        tex.SetPixels32(pixels);tex.wrapMode=TextureWrapMode.Clamp;tex.Apply(true,true);
        return tex;
    }

    internal static void Palette(string skill,out Color core,out Color edge)
    {
        switch(skill){
            case "thunder":core=new Color(.78f,.86f,1);edge=new Color(.30f,.42f,1f);break;
            case "fire":core=new Color(1,.86f,.52f);edge=new Color(1,.30f,.06f);break;
            case "frost":core=new Color(.86f,.97f,1);edge=new Color(.25f,.72f,1);break;
            case "wind":core=new Color(.86f,1,.9f);edge=new Color(.25f,.9f,.55f);break;
            case "gold":core=new Color(1,.95f,.72f);edge=new Color(1,.66f,.16f);break;
            default:core=new Color(1,.95f,.86f);edge=new Color(1,.58f,.22f);break;
        }
    }
    static Vector4 Tint(Color c,float gain,float alpha=1)=>new Vector4(c.r*gain,c.g*gain,c.b*gain,alpha);

    void Billboard(Sheet sheet,Vector3 at,float size,float degrees,int tile,Vector4 color)
    {
        if(size<=0)return;
        float c=Mathf.Cos(degrees*Mathf.Deg2Rad)*size*.5f,s=Mathf.Sin(degrees*Mathf.Deg2Rad)*size*.5f;
        Vector3 x=right*c+up*s,y=up*c-right*s;
        sheet.Quad(at-x-y,at+x-y,at+x+y,at-x+y,tile,color);
    }
    void Line(Sheet sheet,Vector3 a,Vector3 b,float width,int tile,Vector4 color)
    {
        var along=b-a;if(along.sqrMagnitude<1e-10f)return;
        var side=Vector3.Cross(along,a-eye).normalized*(width*.5f);
        sheet.Quad(a-side,b-side,b+side,a+side,tile,color);
    }
    void Flat(Sheet sheet,Vector3 at,float size,float yaw,int tile,Vector4 color)
    {
        var q=Quaternion.Euler(0,yaw,0);Vector3 x=q*Vector3.right*(size*.5f),z=q*Vector3.forward*(size*.5f);
        sheet.Quad(at-x-z,at+x-z,at+x+z,at-x+z,tile,color);
    }
    static Vector4 Shape(int kind,float time,float seed,float erode=0)=>new Vector4(kind,time,seed,erode);
    // 沿一串点拉出面向镜头的能量带，尾部被噪声侵蚀。
    void Ribbon(Sheet unused,List<Vector3> points,float width,Color color,float gain,float fade)
    {
        for(int i=0;i+1<points.Count;i++){
            float u0=i/(float)(points.Count-1),u1=(i+1)/(float)(points.Count-1);
            Vector3 a=points[i],b=points[i+1];var along=b-a;if(along.sqrMagnitude<1e-10f)continue;
            var side=Vector3.Cross(along,a-eye).normalized;
            float w0=width*(.2f+.8f*u0),w1=width*(.2f+.8f*u1);
            energy.Energy(a-side*w0,b-side*w1,b+side*w1,a+side*w0,Tint(color,gain*fade),Shape(0,clock,points.Count*.37f,.15f),u0,u1);
        }
    }
    // 刀光：在握点轨迹和刀尖轨迹之间铺面
    void Blade(Sheet unused,List<Vector3> hilt,List<Vector3> tip,Color color,float gain,float fade)
    {
        int n=Mathf.Min(hilt.Count,tip.Count);
        for(int i=0;i+1<n;i++){
            float u0=i/(float)(n-1),u1=(i+1)/(float)(n-1);
            energy.Energy(hilt[i],hilt[i+1],tip[i+1],tip[i],Tint(color,gain*fade),Shape(0,clock,n*.61f,.1f),u0,u1);
        }
    }
    void Board(Vector3 at,float size,float degrees,Color color,float gain,Vector4 shape)
    {
        if(size<=0 || gain<=.002f)return;
        float c=Mathf.Cos(degrees*Mathf.Deg2Rad)*size*.5f,sn=Mathf.Sin(degrees*Mathf.Deg2Rad)*size*.5f;
        Vector3 x=right*c+up*sn,y=up*c-right*sn;
        energy.Energy(at-x-y,at+x-y,at+x+y,at-x+y,Tint(color,gain),shape);
    }
    void Ground(Vector3 at,float size,float yaw,Color color,float gain,Vector4 shape)
    {
        if(gain<=.002f)return;
        var q=Quaternion.Euler(0,yaw,0);Vector3 x=q*Vector3.right*(size*.5f),z=q*Vector3.forward*(size*.5f);
        energy.Energy(at-x-z,at+x-z,at+x+z,at-x+z,Tint(color,gain),shape);
    }
    // 立着的面，绕竖轴朝向镜头
    void Upright(Vector3 foot,float width,float height,Color color,float gain,Vector4 shape,float lean=0,Vector3 leanTo=default)
    {
        if(gain<=.002f || height<=0)return;
        var toEye=eye-foot;toEye.y=0;
        var side=Vector3.Cross(Vector3.up,toEye.sqrMagnitude>1e-6f?toEye.normalized:Vector3.forward)*(width*.5f);
        var top=Vector3.up*height+leanTo*(lean*height);
        energy.Energy(foot-side,foot+side,foot+side+top,foot-side+top,Tint(color,gain),shape);
    }
    // 剑气：一道向前飞的弯月
    void Crescent(Vector3 centre,Vector3 direction,float radius,float width,float tilt,Color color,float gain,float seed)
    {
        direction.y=0;direction=direction.sqrMagnitude>1e-6f?direction.normalized:Vector3.forward;
        var side=Quaternion.AngleAxis(tilt,direction)*Vector3.Cross(Vector3.up,direction);
        const int n=16;var origin=centre-direction*radius;
        Vector3 P(float t,float r){float a=Mathf.Lerp(22,158,t)*Mathf.Deg2Rad;return origin+(side*Mathf.Cos(a)+direction*Mathf.Sin(a))*r;}
        for(int i=0;i<n;i++){
            float t0=i/(float)n,t1=(i+1)/(float)n;
            float w0=width*Mathf.Sin(t0*Mathf.PI),w1=width*Mathf.Sin(t1*Mathf.PI);
            energy.Energy(P(t0,radius-w0),P(t1,radius-w1),P(t1,radius),P(t0,radius),Tint(color,gain),Shape(0,clock*.6f,seed,0),
                Mathf.Sin(t0*Mathf.PI),Mathf.Sin(t1*Mathf.PI));
        }
    }
    void Flash(Vector3 at,Color color,float intensity,float range)
    {
        if(intensity<=.01f)return;
        if(usedLights==lights.Count){
            var go=new GameObject("对战闪光");go.transform.SetParent(transform,false);
            var l=go.AddComponent<Light>();l.type=LightType.Point;l.shadows=LightShadows.None;l.renderMode=LightRenderMode.ForcePixel;lights.Add(l);
        }
        var light=lights[usedLights++];light.enabled=true;light.transform.position=at;light.color=color;light.intensity=intensity;light.range=range;
    }

    internal void Evaluate(DirectorProject project,StagePlayback stage,FilmLookPass film,int frame)
    {
        glow.Clear();smoke.Clear();energy.Clear();usedLights=0;clock=frame/(float)Mathf.Max(1,project.fps);
        film?.post.ClearTransient();
        bool showEffects=!project.muteProceduralCombatEffects;
        var impacts=showEffects?stage.FightImpacts(project):null;
        if(impacts!=null && impacts.Count>0){
            var cam=stage.FilmCamera.transform;right=cam.right;up=cam.up;eye=cam.position;
            dusk=Mathf.Clamp(RenderSettings.ambientSkyColor.grayscale*1.4f+.12f,.12f,1);
            float now=stage.FightSeconds(project,frame);int fps=Mathf.Max(1,project.fps);
            float flash=0,radial=0,chroma=0;Vector3 ripple=Vector3.zero;Vector2 center=new Vector2(.5f,.5f);Color flashTint=Color.white;float strongest=0;
            foreach(var hit in impacts){
                Palette(hit.skill,out var core,out var edge);
                int seed=Seed(hit.beat);
                bool skilled=!string.IsNullOrEmpty(hit.skill);
                Motion(project,stage,hit,now,core,edge,skilled);
                if(skilled)Charge(project,stage,hit,now,core,edge,seed);
                if(hit.launch>=0)Projectile(project,stage,hit,now,core,edge,seed);
                float age=(frame-hit.frame)/(float)fps;
                if(hit.frame<0 || age<0)continue;
                bool landed=hit.kind=="hit"||hit.kind=="block"||hit.kind=="clash"||hit.kind=="counter"||hit.kind=="ground";
                if(!landed)continue;
                float power=hit.power*(hit.kind=="block"?.8f:1)*(skilled?1.25f:1);
                Burst(hit,age,power,core,edge,seed,skilled);
                if(hit.launch>=0)Landing(hit,age,power,core,edge,seed);
                if(age<.42f){float wave=.016f*power*(1-age/.42f);if(wave>ripple.z)ripple=new Vector3(.02f+age*1.25f,.055f,wave);}
                // 画面的瞬时反应取最强的那一下
                float weight=power*Mathf.Clamp01(1-age/.25f);
                if(weight>strongest){
                    strongest=weight;
                    var view=stage.FilmCamera.WorldToViewportPoint(hit.point);
                    if(view.z>0)center=new Vector2(Mathf.Clamp01(view.x),Mathf.Clamp01(view.y));
                    flashTint=Color.Lerp(Color.white,edge,.35f);
                }
                flash=Mathf.Max(flash,.02f*power*Mathf.Clamp01(1-age*fps/2.2f));
                radial=Mathf.Max(radial,.035f*power*Mathf.Pow(Mathf.Clamp01(1-age/.24f),2));
                chroma=Mathf.Max(chroma,.0035f*power*Mathf.Pow(Mathf.Clamp01(1-age/.2f),2));
            }
            if(film!=null){film.post.flash=flash;film.post.radial=Mathf.Min(.2f,radial);film.post.chroma=Mathf.Min(.008f,chroma);film.post.center=center;film.post.flashTint=flashTint;film.post.ripple=ripple;}
        }
        StageReaction(impacts,frame,Mathf.Max(1,project.fps));
        for(int i=usedLights;i<lights.Count;i++)lights[i].enabled=false;
        if(showEffects)Dashes(project,stage,frame);
        glow.Apply();smoke.Apply();energy.Apply();
    }

    // 接触那一下：闪光、十字星、冲击环、火星、尘土；重击再加地裂和碎块。
    void Burst(FightImpact hit,float age,float power,Color core,Color edge,int seed,bool skilled)
    {
        Vector3 at=hit.point;float ground=hit.ground+.012f;
        // 镜头贴得近时把大形体收小，不让一下命中盖住整个画面
        float near=Mathf.Clamp(Vector3.Distance(eye,at)/5.5f,.4f,1);
        if(age<.16f){
            float k=1-age/.16f;
            Billboard(glow,at,(.2f+.26f*power)*(.7f+age*5),0,Glow,Tint(Color.Lerp(core,edge,.25f),3.2f*k*k));
            Board(at,(1.1f+.9f*power)*near,Hash(seed,3)*360,Color.Lerp(core,edge,.5f),1.8f*k*near,Shape(4,age/.16f,seed*.013f));
        }
        if(age<.32f){
            float k=age/.32f,radius=.1f+.9f*power*(1-(1-k)*(1-k));
            Board(at,radius*2.4f*near,0,edge,1.5f*(1-k)*(1-k)*near,Shape(6,clock,seed*.017f));
        }
        Flash(at+Vector3.up*.15f-hit.direction*.2f,Color.Lerp(core,edge,.6f),3.2f*power*Mathf.Pow(Mathf.Clamp01(1-age/.22f),2),6);
        int sparks=Mathf.RoundToInt(18+16*power);
        for(int i=0;i<sparks;i++){
            float life=.22f+.5f*Hash(seed,i*5+1);if(age>=life)continue;
            float yaw=Hash(seed,i*5+2)*Mathf.PI*2,lift=Mathf.Lerp(-.15f,.95f,Hash(seed,i*5+3));
            var dir=(new Vector3(Mathf.Cos(yaw),0,Mathf.Sin(yaw))*Mathf.Sqrt(1-lift*lift)+Vector3.up*lift+hit.direction*.55f).normalized;
            float speed=(2.5f+8.5f*Hash(seed,i*5+4))*Mathf.Sqrt(power);
            Vector3 P(float t){var p=at+dir*(speed*t*(1-.7f*t/life))+Vector3.down*(4.2f*t*t);if(p.y<ground)p.y=ground;return p;}
            float k=age/life;
            Line(glow,P(Mathf.Max(0,age-.04f)),P(age),.014f+.022f*Hash(seed,i*5),Streak,Tint(Color.Lerp(core,edge,k),7*(1-k)));
        }
        if(hit.kind!="block" && age<1.1f){
            var foot=new Vector3(at.x,ground,at.z)+hit.direction*.25f;
            for(int i=0;i<8;i++){
                float life=.6f+.5f*Hash(seed,i*3+40);if(age>=life)continue;float k=age/life;
                var drift=new Vector3(Hash(seed,i*3+41)-.5f,0,Hash(seed,i*3+42)-.5f)*.7f+hit.direction*(.9f*Hash(seed,i*3+43));
                Billboard(smoke,foot+drift*(.25f+k)+Vector3.up*(.1f+.45f*k),.3f+1.1f*k*power,Hash(seed,i)*360,Puff,
                    new Vector4(.42f*dusk,.40f*dusk,.38f*dusk,.34f*(1-k)*Mathf.Min(1,age*14)));
            }
        }
        if(power>=1.45f && hit.kind!="block"){
            var centre=new Vector3(at.x,ground,at.z)+hit.direction*.35f;float size=1.6f+1.1f*power,yaw=Hash(seed,60)*360;
            float fade=Mathf.Clamp01(1-(age-9)/2);
            Flat(smoke,centre,size,yaw,Crack,new Vector4(.012f,.012f,.016f,.92f*fade*Mathf.Min(1,age*20)));
            if(age<1.6f)Flat(glow,centre+Vector3.up*.004f,size,yaw,Crack,Tint(edge,(skilled?5:2.4f)*Mathf.Pow(1-age/1.6f,2)));
            if(age<.5f){float k=age/.5f;Flat(smoke,centre+Vector3.up*.02f,(1+3.4f*k)*power,0,Ring,new Vector4(.5f*dusk,.48f*dusk,.45f*dusk,.5f*(1-k)));}
            for(int i=0;i<14;i++){
                float life=.5f+.5f*Hash(seed,i*4+70);if(age>=life)continue;
                float a=Hash(seed,i*4+71)*Mathf.PI*2;var dir=new Vector3(Mathf.Cos(a)*.6f,1,Mathf.Sin(a)*.6f).normalized;
                float speed=3+4*Hash(seed,i*4+72);var p=centre+dir*(speed*age)+Vector3.down*(4.9f*age*age);if(p.y<ground)continue;
                Billboard(smoke,p,.05f+.09f*Hash(seed,i*4+73),age*720*(Hash(seed,i)-.5f),Shard,new Vector4(.07f,.07f,.08f,1));
            }
        }
        if(!skilled)return;
        switch(hit.skill){
            case "thunder":
                if(age<.2f)for(int bolt=0;bolt<3;bolt++){
                    path.Clear();int flicker=Mathf.FloorToInt(age*48);
                    Vector3 top=at+new Vector3((Hash(seed,bolt+90)-.5f)*2.5f,5.5f,(Hash(seed,bolt+95)-.5f)*2.5f);
                    for(int s=0;s<=9;s++){
                        float u=s/9f;var p=Vector3.Lerp(top,at,u);
                        if(s>0 && s<9)p+=new Vector3(Hash(seed+flicker*13+bolt,s)-.5f,0,Hash(seed+flicker*17+bolt,s+20)-.5f)*.7f;
                        path.Add(p);
                    }
                    for(int s=0;s<9;s++)Line(glow,path[s],path[s+1],.09f,Streak,Tint(core,9*(1-age/.2f)));
                }
                break;
            case "fire":
                for(int i=0;i<16;i++){
                    float life=.6f+.8f*Hash(seed,i+110);if(age>=life)continue;float k=age/life;
                    var p=at+new Vector3(Hash(seed,i+120)-.5f,0,Hash(seed,i+130)-.5f)*(.3f+1.2f*k)+Vector3.up*(1.7f*k*(.4f+Hash(seed,i+140)));
                    Billboard(glow,p,i<6?(.4f+.7f*k)*(1-k*.4f):.05f,Hash(seed,i)*360,i<6?Puff:Glow,Tint(Color.Lerp(core,edge,k),(i<6?1.3f:8)*(1-k)));
                }
                break;
            case "frost":
                for(int i=0;i<12;i++){
                    float life=.35f+.4f*Hash(seed,i+150);if(age>=life)continue;float k=age/life;
                    float a=Hash(seed,i+160)*Mathf.PI*2;var dir=new Vector3(Mathf.Cos(a),.2f+.8f*Hash(seed,i+170),Mathf.Sin(a)).normalized;
                    Billboard(glow,at+dir*(3.2f*age),.04f+.05f*Hash(seed,i+180),a*57+age*300,Shard,Tint(core,5*(1-k)));
                }
                if(age<.9f)Flat(smoke,new Vector3(at.x,ground+.03f,at.z),1+2.6f*age,0,Puff,new Vector4(.75f*dusk,.88f*dusk,.95f*dusk,.3f*(1-age/.9f)));
                break;
            case "wind":
                if(age<.4f)for(int arc=0;arc<3;arc++){
                    path.Clear();float spin=age*900+arc*120;
                    for(int s=0;s<=10;s++){float a=(spin+s*14)*Mathf.Deg2Rad;path.Add(at+new Vector3(Mathf.Cos(a),.15f*arc-.1f,Mathf.Sin(a))*(.5f+2.2f*age));}
                    Ribbon(glow,path,.16f,core,5,1-age/.4f);
                }
                break;
        }
    }

    // 出手过程：拳脚的弧光，或握在手里的光刃和刀光。
    void Motion(DirectorProject project,StagePlayback stage,FightImpact hit,float now,Color core,Color edge,bool skilled)
    {
        float strike=hit.launch>=0?hit.launch:hit.time;
        const float lead=.24f,tail=.07f,span=.17f;
        float begin=strike-lead,end=strike+tail;
        if(hit.weapon){
            float show=Mathf.Clamp01((now-(strike-.7f))/.12f)*Mathf.Clamp01((strike+.55f-now)/.15f);
            string side=hit.limb=="lhand"?"l":"r";
            if(show>0 && stage.FightPoint(project,hit.attacker,side+"hand",now,out var hand) && stage.FightPoint(project,hit.attacker,side+"tip",now,out var tip)){
                Line(glow,hand,tip,.13f*show,Streak,Tint(edge,5*show));Line(glow,hand,tip,.045f*show,Streak,Tint(core,12*show));
                Billboard(glow,tip,.22f*show,0,Glow,Tint(core,4));
                Flash((hand+tip)*.5f,edge,1.6f*show,3.5f);
            }
        }
        if(now<begin || now>end+.14f)return;
        float fade=now>end?1-(now-end)/.14f:1;
        float from=Mathf.Max(begin,now-span),to=Mathf.Min(now,end);
        if(to-from<.004f)return;
        path.Clear();pathB.Clear();const int steps=14;
        for(int i=0;i<=steps;i++){
            float t=Mathf.Lerp(from,to,i/(float)steps);
            if(hit.weapon){
                string side=hit.limb=="lhand"?"l":"r";
                if(stage.FightPoint(project,hit.attacker,side+"hand",t,out var hand) && stage.FightPoint(project,hit.attacker,side+"tip",t,out var tip)){path.Add(hand);pathB.Add(tip);}
            }else if(stage.FightPoint(project,hit.attacker,hit.limb,t,out var p))path.Add(p);
        }
        if(hit.weapon){if(path.Count>2)Blade(glow,path,pathB,Color.Lerp(core,edge,.5f),6,fade);}
        else if(path.Count>2)Ribbon(glow,path,skilled?.2f:.055f,skilled?edge:new Color(.8f,.86f,1),skilled?4.5f:.55f*Mathf.Min(1.5f,hit.power),fade);
    }

    // 远程技能：出手前在手上聚光，离手后拖着尾迹飞向目标。
    void Projectile(DirectorProject project,StagePlayback stage,FightImpact hit,float now,Color core,Color edge,int seed)
    {
        float charge=.55f;
        if(now>=hit.launch-charge && now<hit.launch && stage.FightPoint(project,hit.attacker,hit.limb,now,out var hand)){
            float k=(now-(hit.launch-charge))/charge;
            Billboard(glow,hand,.2f+.35f*k,now*300,Glow,Tint(core,2+5*k));
            Flash(hand,edge,1+3.5f*k,4);
            for(int i=0;i<18;i++){
                float phase=Mathf.Repeat(k*2.2f+Hash(seed,i+200),1);float a=Hash(seed,i+210)*Mathf.PI*2,b=Hash(seed,i+220)*2-1;
                var dir=new Vector3(Mathf.Cos(a)*Mathf.Sqrt(1-b*b),b,Mathf.Sin(a)*Mathf.Sqrt(1-b*b));
                float r0=.9f*(1-phase),r1=.9f*(1-Mathf.Min(1,phase+.12f));
                Line(glow,hand+dir*r0,hand+dir*r1,.02f,Streak,Tint(edge,6*phase));
            }
        }
        if(now<hit.launch || now>=hit.time)return;
        float flight=Mathf.Max(.02f,hit.time-hit.launch);
        Vector3 At(float t){float u=Mathf.Clamp01((t-hit.launch)/flight);return Vector3.Lerp(hit.origin,hit.point,u)+Vector3.up*(Mathf.Sin(u*Mathf.PI)*.22f);}
        var head=At(now);float progress=Mathf.Clamp01((now-hit.launch)/flight);
        var travel=hit.point-hit.origin;travel.y=0;var heading=travel.sqrMagnitude>1e-6f?travel.normalized:Vector3.forward;
        if(hit.form=="strike" || hit.form=="pillar"){
            // 目标脚下先亮起一圈，告诉观众要落在哪
            var spot=new Vector3(hit.point.x,hit.ground+.02f,hit.point.z);
            Ground(spot,hit.form=="pillar"?3.2f:2.2f,clock*40,edge,1.2f+3*progress,Shape(1,clock*2,seed*.01f));
            return;
        }
        if(hit.form=="wave"){
            var centre=Vector3.Lerp(hit.origin,hit.point,progress);
            Crescent(centre,heading,1.25f,.42f,72,edge,5,seed*.011f);
            Crescent(centre-heading*.35f,heading,1.1f,.3f,72,edge,2.5f,seed*.019f);
            Flash(centre,edge,3,5);
            for(int i=0;i<10;i++){
                float born=hit.launch+flight*Hash(seed,i+300);if(now<born)continue;float age=now-born;if(age>.3f)continue;
                var p=Vector3.Lerp(hit.origin,hit.point,(born-hit.launch)/flight)+new Vector3(Hash(seed,i+310)-.5f,Hash(seed,i+320)-.5f,Hash(seed,i+330)-.5f)*(.4f+2*age);
                Billboard(glow,p,.05f,0,Glow,Tint(core,7*(1-age/.3f)));
            }
            return;
        }
        if(hit.form=="spikes"){Spikes(hit,now,edge,core,seed);return;}
        if(hit.form=="tornado"){
            var foot=Vector3.Lerp(new Vector3(hit.origin.x,hit.ground,hit.origin.z),new Vector3(hit.point.x,hit.ground,hit.point.z),progress);
            Tornado(foot,1,core,edge,seed);return;
        }
        Billboard(glow,head,.6f,0,Glow,Tint(edge,4));Billboard(glow,head,.16f,0,Disc,Tint(core,9));
        Billboard(glow,head,1.0f,now*500,Flare,Tint(core,2));
        Flash(head,edge,3.2f,5);
        path.Clear();for(int i=0;i<=10;i++)path.Add(At(now-.16f*(1-i/10f)));
        Ribbon(glow,path,.34f,Color.Lerp(core,edge,.6f),7,1);
        for(int i=0;i<12;i++){
            float born=hit.launch+flight*Hash(seed,i+230);if(now<born)continue;float age=now-born;if(age>.35f)continue;
            var p=At(born)+new Vector3(Hash(seed,i+240)-.5f,Hash(seed,i+250)-.2f,Hash(seed,i+260)-.5f)*(1.6f*age)+Vector3.down*(1.5f*age*age);
            Billboard(glow,p,.05f,0,Glow,Tint(core,8*(1-age/.35f)));
        }
    }

    // 出手前脚下亮起法阵，离手后很快散去。
    void Charge(DirectorProject project,StagePlayback stage,FightImpact hit,float now,Color core,Color edge,int seed)
    {
        float release=hit.launch>=0?hit.launch:hit.time,lead=hit.launch>=0?.85f:.5f;
        float k=Mathf.Clamp01((now-(release-lead))/lead),after=now-release;
        if(now<release-lead || after>.3f)return;
        float show=after>0?1-after/.3f:k;
        if(!stage.FightPoint(project,hit.attacker,"chest",Mathf.Min(now,release),out var body))return;
        var spot=new Vector3(body.x,hit.ground+.02f,body.z);
        float size=(hit.launch>=0?2.6f:1.9f)*(.6f+.4f*k);
        Ground(spot,size,clock*30,edge,(1+2.4f*k)*show,Shape(1,clock*1.6f,seed*.01f));
        if(hit.launch<0)return;
        // 光点从地面升起，汇到手上
        for(int i=0;i<12;i++){
            float phase=Mathf.Repeat(clock*1.3f+Hash(seed,i+400),1);float a=Hash(seed,i+410)*Mathf.PI*2,r=size*.42f*Hash(seed,i+420);
            Billboard(glow,spot+new Vector3(Mathf.Cos(a)*r,phase*1.5f,Mathf.Sin(a)*r),.035f+.03f*(1-phase),0,Glow,Tint(core,5*show*(1-phase)));
        }
    }

    // 远程技能落下的那一刻，各样式自己的大形体。
    void Landing(FightImpact hit,float age,float power,Color core,Color edge,int seed)
    {
        var spot=new Vector3(hit.point.x,hit.ground+.02f,hit.point.z);
        switch(hit.form){
            case "strike":
                if(age<.26f){
                    float k=1-age/.26f;
                    Upright(spot,.9f+age*2.5f,11,edge,3.5f*k,Shape(2,clock*3,seed*.01f));
                    for(int bolt=0;bolt<4;bolt++){
                        path.Clear();int flicker=Mathf.FloorToInt(age*60);
                        Vector3 top=spot+new Vector3((Hash(seed,bolt+500)-.5f)*3,9,(Hash(seed,bolt+505)-.5f)*3);
                        for(int n=0;n<=12;n++){
                            var p=Vector3.Lerp(top,spot,n/12f);
                            if(n>0 && n<12)p+=new Vector3(Hash(seed+flicker*13+bolt,n)-.5f,0,Hash(seed+flicker*17+bolt,n+20)-.5f)*.9f;
                            path.Add(p);
                        }
                        for(int n=0;n<12;n++){Line(glow,path[n],path[n+1],.16f,Streak,Tint(edge,5*k));Line(glow,path[n],path[n+1],.05f,Streak,Tint(core,12*k));}
                    }
                    Flash(spot+Vector3.up,edge,5*k,10);
                }
                if(age<1.4f)Ground(spot,3.4f,seed,edge,2.2f*Mathf.Pow(1-age/1.4f,2),Shape(1,clock*.4f,seed*.01f));
                break;
            case "pillar":
                if(age<.85f){
                    float grow=Mathf.Clamp01(age/.07f),fade=1-Mathf.Clamp01((age-.45f)/.4f);
                    Upright(spot,2.0f*grow*(.8f+.2f*fade),10,edge,3.2f*fade,Shape(2,clock*2.2f,seed*.01f));
                    Upright(spot,.7f*grow,10,Color.Lerp(core,edge,.5f),3.5f*fade,Shape(2,clock*3.1f,seed*.02f));
                    Ground(spot,4.2f,clock*60,edge,3*fade,Shape(1,clock*2.4f,seed*.01f));
                    Flash(spot+Vector3.up*1.5f,Color.Lerp(core,edge,.5f),4*fade,9);
                    for(int i=0;i<16;i++){
                        float phase=Mathf.Repeat(age*1.6f+Hash(seed,i+520),1);float a=Hash(seed,i+530)*Mathf.PI*2,r=.4f+.9f*Hash(seed,i+540);
                        Billboard(glow,spot+new Vector3(Mathf.Cos(a)*r,phase*5,Mathf.Sin(a)*r),.05f,0,Glow,Tint(core,6*fade*(1-phase)));
                    }
                }
                break;
            case "spikes":
                // 目标脚下炸出一簇大冰锥，停一会儿再碎
                for(int i=0;i<7;i++){
                    float a=i*(Mathf.PI*2/7)+Hash(seed,i+560),r=i==0?0:.35f+.35f*Hash(seed,i+570);
                    float rise=Mathf.Clamp01(age/.06f),life=1-Mathf.Clamp01((age-1.3f)/.35f);
                    var foot=spot+new Vector3(Mathf.Cos(a)*r,0,Mathf.Sin(a)*r);var lean=new Vector3(Mathf.Cos(a),0,Mathf.Sin(a));
                    float h=(i==0?2.1f:1.1f+.7f*Hash(seed,i+580))*rise;
                    Upright(foot,h*.34f,h,edge,2.4f*life,Shape(5,0,i),i==0?0:.28f,lean);
                }
                if(age<1.2f)Flat(smoke,spot+Vector3.up*.03f,1.5f+2.5f*age,0,Puff,new Vector4(.75f*dusk,.88f*dusk,.95f*dusk,.3f*(1-age/1.2f)));
                break;
            case "tornado":
                if(age<.9f)Tornado(spot,1-age/.9f,core,edge,seed);
                break;
            default:
                if(age<.35f)Ground(spot,2.6f+3*age,seed,edge,2.5f*(1-age/.35f),Shape(6,clock,seed*.01f));
                break;
        }
    }

    // 冰锥沿地面一路刺向目标，前面的先冒出来。
    void Spikes(FightImpact hit,float now,Color edge,Color core,int seed)
    {
        Vector3 from=new Vector3(hit.origin.x,hit.ground,hit.origin.z),to=new Vector3(hit.point.x,hit.ground,hit.point.z);
        float length=Vector3.Distance(from,to),flight=Mathf.Max(.02f,hit.time-hit.launch);
        var dir=length>1e-4f?(to-from)/length:Vector3.forward;var side=Vector3.Cross(Vector3.up,dir);
        int count=Mathf.Clamp(Mathf.RoundToInt(length/.42f),2,40);
        for(int i=1;i<count;i++){
            float at=i/(float)count,born=hit.launch+flight*at,age=now-born;
            if(age<0 || age>1.1f)continue;
            float rise=Mathf.Clamp01(age/.05f),life=1-Mathf.Clamp01((age-.7f)/.4f);
            float h=(.55f+.7f*Hash(seed,i+600))*rise;
            var foot=Vector3.Lerp(from,to,at)+side*((Hash(seed,i+610)-.5f)*.5f);
            Upright(foot,h*.36f,h,edge,2.2f*life,Shape(5,0,i),.35f,dir);
        }
    }

    // 旋风：一圈圈上宽下窄的气流绕着转，卷起尘土。
    void Tornado(Vector3 foot,float strength,Color core,Color edge,int seed)
    {
        for(int level=0;level<9;level++){
            float y=.15f+level*.36f,radius=.28f+level*.13f,spin=clock*(760-level*40)+level*47;
            path.Clear();
            for(int n=0;n<=12;n++){float a=(spin+n*16)*Mathf.Deg2Rad;path.Add(foot+new Vector3(Mathf.Cos(a)*radius,y+n*.012f,Mathf.Sin(a)*radius));}
            Ribbon(energy,path,.1f+level*.012f,edge,3.4f,strength);
        }
        for(int i=0;i<8;i++){
            float phase=Mathf.Repeat(clock*.9f+Hash(seed,i+700),1);float a=clock*5+i*.8f,r=.5f+phase*1.1f;
            Billboard(smoke,foot+new Vector3(Mathf.Cos(a)*r,phase*2.6f,Mathf.Sin(a)*r),.5f+.7f*phase,i*50,Puff,new Vector4(.5f*dusk,.5f*dusk,.48f*dusk,.3f*strength*(1-phase)));
        }
        Flash(foot+Vector3.up,edge,2*strength,5);
    }

    // 冲步：起点蹬起尘土，身后拖几道速度线。
    void Dashes(DirectorProject project,StagePlayback stage,int frame)
    {
        var dashes=stage.FightDashes(project);if(dashes==null)return;
        float now=stage.FightSeconds(project,frame);
        foreach(var dash in dashes){
            float age=now-dash.start;if(age<0 || age>.7f)continue;
            var travel=dash.to-dash.from;travel.y=0;float distance=travel.magnitude;if(distance<.01f)continue;
            var dir=travel/distance;int seed=Seed(dash.actor)+Mathf.RoundToInt(dash.start*100);
            var origin=new Vector3(dash.from.x,dash.ground+.05f,dash.from.z);
            for(int i=0;i<7;i++){
                float life=.4f+.3f*Hash(seed,i);if(age>=life)continue;float k=age/life;
                var drift=-dir*(.3f+.8f*Hash(seed,i+10))+new Vector3(Hash(seed,i+20)-.5f,0,Hash(seed,i+30)-.5f)*.5f;
                Billboard(smoke,origin+drift*k+Vector3.up*(.1f+.4f*k),.3f+.9f*k,Hash(seed,i)*360,Puff,new Vector4(.42f*dusk,.4f*dusk,.38f*dusk,.36f*(1-k)*Mathf.Min(1,age*20)));
            }
            float span=Mathf.Max(.02f,dash.end-dash.start),fade=1-Mathf.Clamp01((now-dash.end)/.12f);
            if(fade<=0)continue;
            float progress=Mathf.Clamp01(age/span);var head=Vector3.Lerp(dash.from,dash.to,progress);
            for(int i=0;i<8;i++){
                float y=.35f+1.3f*Hash(seed,i+40),lateral=(Hash(seed,i+50)-.5f)*.7f,len=distance*(.35f+.5f*Hash(seed,i+60))*progress;
                var a=head+Vector3.up*y+Vector3.Cross(Vector3.up,dir)*lateral-dir*.2f;
                Line(glow,a-dir*len,a,.02f,Streak,Tint(Color.white,1.6f*fade));
            }
        }
    }

    // 场地的反应：重击和落雷让附近的灯火猛地一亮再晃几下；雨地上溅起水花。
    void StageReaction(IReadOnlyList<FightImpact> impacts,int frame,int fps)
    {
        var lamps=SetDesigner.StageLamps;
        for(int i=lamps.Count-1;i>=0;i--){
            if(lamps[i]==null){lamps.RemoveAt(i);SetDesigner.StageLampPower.RemoveAt(i);continue;}
            float gain=1;
            if(impacts!=null)foreach(var hit in impacts){
                if(hit.frame<0 || frame<hit.frame || hit.kind=="miss" || hit.kind=="dodge")continue;
                float age=(frame-hit.frame)/(float)fps;if(age>.9f)continue;
                float strength=Mathf.Max(0,hit.power-.9f)+(hit.launch>=0?.5f:0);if(strength<=0)continue;
                float near=1/(1+Vector3.Distance(lamps[i].transform.position,hit.point)*.25f);
                gain+=strength*near*Mathf.Exp(-age/.25f)*(1.2f+.8f*Mathf.Sin(age*42+i*1.7f));
            }
            lamps[i].intensity=SetDesigner.StageLampPower[i]*Mathf.Max(.2f,gain);
        }
        if(impacts==null || RenderSettings.fog==false)return;
        foreach(var hit in impacts){
            if(hit.frame<0 || frame<hit.frame || (hit.kind!="hit" && hit.kind!="ground" && hit.kind!="block"))continue;
            float age=(frame-hit.frame)/(float)fps;if(age>.5f)continue;
            // 脚下的积水被震起一圈
            var spot=new Vector3(hit.point.x,hit.ground+.015f,hit.point.z)+hit.direction*.3f;int seed=Seed(hit.beat)+77;
            float k=age/.5f;
            Ground(spot,(.5f+2.2f*k)*Mathf.Min(1.5f,hit.power),seed,new Color(.55f,.7f,.9f),.9f*(1-k)*(1-k),Shape(6,clock,seed*.01f));
            for(int i=0;i<10;i++){
                float a=Hash(seed,i)*Mathf.PI*2,r=.25f+.5f*Hash(seed,i+10),up=1.6f+1.8f*Hash(seed,i+20);
                var from=spot+new Vector3(Mathf.Cos(a)*r,0,Mathf.Sin(a)*r);
                float y=up*age-4.9f*age*age;if(y<0)continue;
                Line(glow,from+Vector3.up*y,from+Vector3.up*(y+.07f)+new Vector3(Mathf.Cos(a),0,Mathf.Sin(a))*(.4f*age),.012f,Streak,Tint(new Color(.7f,.82f,1),1.6f*(1-k)));
            }
        }
    }
}
