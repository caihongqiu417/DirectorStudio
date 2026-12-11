using System;
using System.Collections.Generic;
using UnityEngine;
using UnityEngine.Rendering;

[Serializable] public sealed class CombatEffectSettings
{
    public bool trail=true,impact=true;
    public float radius=.024f,lifetime=.42f;
    public int particles=24;
    public string style="basic",palette="5BCDC8";
    public bool charge=true;
    public float span=.56f,chargeLead=.46f,trailTime=.22f,chargePeak=.72f,impactPeak=.28f;
    public float bend=1,roll;
}

public sealed partial class CombatCue
{
    public CombatEffectSettings effects=new CombatEffectSettings();
}

public sealed partial class SetDesigner
{
    CombatEffects combatEffects;
    internal void ApplyCombatEffects(DirectorProject project,StagePlayback stage,int frame)
    {
        if(combatEffects==null){
            if(project.combatCues==null || project.combatCues.Count==0)return;
            combatEffects=Child(transform,"战斗轨迹与接触反馈").gameObject.AddComponent<CombatEffects>();
            Material Make(string title,Color color,Color light,float roughness){
                var m=Own(surface,title);m.SetColor("_Color",color);m.SetColor("_Glow",light);m.SetFloat("_Roughness",roughness);return m;
            }
            combatEffects.Initialize(new[]{
                Make("飞行光迹",new Color(.24f,.72f,.95f),new Color(.25f,2.2f,3.3f),.29f),
                Make("击中碎光",new Color(.65f,.22f,.07f),new Color(3f,.75f,.15f),.45f),
                Make("格挡弧光",new Color(.43f,.77f,.98f),new Color(.8f,2.25f,3f),.18f),
                Make("地面碎屑",new Color(.3f,.20f,.105f),Color.black,.86f),
                Make("水花与涟漪",new Color(.18f,.48f,.58f),new Color(.02f,.12f,.17f),.16f)
            });
        }
        combatEffects.Evaluate(project,stage,frame);
    }
}

/* 由战斗求值器的真实接触点和法线产生效果。每次按作品时间重算，镜头和播放方向不参与随机采样。 */
public sealed partial class CombatEffects : MonoBehaviour
{
    enum Layer { Flight, Hit, Guard, Ground, Water }
    readonly List<List<Vector3>> streams=new List<List<Vector3>>();
    readonly List<int> sizes=new List<int>();
    readonly List<Material> inks=new List<Material>();
    readonly List<string> paletteKeys=new List<string>();
    int paletteSlot;bool inkChanged;
    readonly List<Vector3> vertices=new List<Vector3>();
    readonly List<int> triangles=new List<int>();
    Mesh mesh;MeshRenderer display;
    internal int Revision{get;private set;}
    internal int Topology{get;private set;}
    internal int Count{get;private set;}

    internal void Initialize(Material[] materials)
    {
        foreach(var m in materials){inks.Add(m);streams.Add(new List<Vector3>());sizes.Add(0);}
        mesh=new Mesh{name="战斗轨迹、水花和接触粒子",indexFormat=IndexFormat.UInt32};mesh.MarkDynamic();
        gameObject.AddComponent<MeshFilter>().sharedMesh=mesh;
        display=gameObject.AddComponent<MeshRenderer>();display.sharedMaterials=materials;display.shadowCastingMode=ShadowCastingMode.Off;display.enabled=false;
    }

    static Vector3 Side(Vector3 axis)=>Vector3.Cross(axis,Mathf.Abs(axis.y)<.85f?Vector3.up:Vector3.right).normalized;
    static uint Seed(string id){uint state=2166136261u;foreach(char ch in id)state=unchecked((state^ch)*16777619u);return state;}
    static float Random(ref uint seed){seed=unchecked(1664525u*seed+1013904223u);return (seed>>8)/16777216f;}

    // 三角截面的实体可从侧面和反打看见。所有子网格的每条线段共用五顶点拓扑。
    void Stroke(Layer layer,Vector3 tail,Vector3 head,float radius)
    {
        Vector3 delta=head-tail;if(delta.sqrMagnitude<1e-10f || radius<=0)return;
        var axis=delta.normalized;var side=Side(axis);var across=Vector3.Cross(axis,side);var middle=Vector3.Lerp(tail,head,.55f);
        var group=streams[(int)layer];group.Add(tail);group.Add(head);group.Add(middle+side*radius);
        group.Add(middle+radius*(-.5f*side+.8660254f*across));group.Add(middle+radius*(-.5f*side-.8660254f*across));
    }
    void Ring(Layer layer,Vector3 center,Vector3 u,Vector3 v,float radius,float width)
    {
        const int sides=24;Vector3 prev=center+radius*u;
        for(int i=1;i<=sides;i++){
            float a=2*Mathf.PI*i/sides;var next=center+radius*(Mathf.Cos(a)*u+Mathf.Sin(a)*v);
            // 线段在接缝处交叠。相邻弧段的锥尖若只在一点相碰，斜视时会变成一圈断点。
            var overlap=(next-prev)*.45f;
            Stroke(layer,prev-overlap,next+overlap,width);prev=next;
        }
    }
    void Trail(CombatCue cue,CombatResult result,int frame,int fps)
    {
        if(!cue.effects.trail || !cue.projectile || frame<cue.launch || result.resolved)return;
        int span=Math.Max(1,cue.impact-cue.launch);float t=Mathf.Clamp01((frame-cue.launch)/(float)span);
        // 只取约 0.12 秒的路径，弧线由判定飞行位置的同一函数提供。
        float tail=Mathf.Max(0,t-.12f*fps/span);var prev=StagePlayback.FlightPoint(result.origin,result.end,cue.arcHeight,tail);
        const int segments=6;
        for(int i=1;i<=segments;i++){
            float u=i/(float)segments;
            var next=i==segments?result.tip:StagePlayback.FlightPoint(result.origin,result.end,cue.arcHeight,Mathf.Lerp(tail,t,u));
            var overlap=(next-prev)*.4f;
            Stroke(Layer.Flight,i==1?prev:prev-overlap,i==segments?next:next+overlap,cue.effects.radius*(.17f+.83f*u));prev=next;
        }
    }
    void Impact(CombatCue cue,CombatResult hit,float age)
    {
        var fx=cue.effects;if(!fx.impact||!hit.resolved||hit.kind=="Miss"||age<0||age>=fx.lifetime||hit.normal.sqrMagnitude<1e-8f)return;
        var layer=hit.surface=="Water"?Layer.Water:hit.surface=="Ground"?Layer.Ground:hit.kind=="Block"?Layer.Guard:Layer.Hit;
        var normal=hit.normal.normalized;var u=Side(normal);var v=Vector3.Cross(normal,u);
        float phase=age/fx.lifetime;float strength=Mathf.Clamp(cue.strength,.1f,3f);
        var origin=hit.point+normal*.004f;
        if(layer==Layer.Guard || layer==Layer.Water){
            float maxRadius=(layer==Layer.Water?.46f:.29f)*Mathf.Sqrt(strength);
            Ring(layer,origin,u,v,Mathf.Lerp(.015f,maxRadius,Mathf.Sqrt(phase)),fx.radius*.32f*(1-phase));
        }
        uint seed=Seed(cue.id);int count=Mathf.Clamp(fx.particles,0,96);
        for(int i=0;i<count;i++){
            float angle=2*Mathf.PI*Random(ref seed),height=Mathf.Lerp(.2f,.96f,Random(ref seed));
            var velocity=(normal*height+(Mathf.Cos(angle)*u+Mathf.Sin(angle)*v)*Mathf.Sqrt(1-height*height));
            velocity*=Mathf.Lerp(.75f,3.4f,Random(ref seed))*Mathf.Sqrt(strength);
            float life=fx.lifetime*Mathf.Lerp(.52f,1f,Random(ref seed));if(age>=life)continue;
            var pos=origin+age*(velocity+Physics.gravity*(.5f*age));if(Vector3.Dot(pos-hit.point,normal)<0)continue;
            float r=fx.radius*(layer==Layer.Ground?.42f:.23f)*(1-age/life);
            var tangent=velocity+Physics.gravity*age;
            Stroke(layer,pos-tangent*Mathf.Min(.019f,age+.003f),pos+tangent.normalized*r,r);
        }
    }
    internal void Evaluate(DirectorProject project,StagePlayback stage,int frame)
    {
        foreach(var s in streams)s.Clear();
        foreach(var n in stripNormals)n.Clear();
        paletteSlot=0;inkChanged=false;
        if(!project.muteProceduralCombatEffects && project.combatCues!=null)foreach(var cue in project.combatCues){
            if(cue.effects==null || !stage.TryGetCombat(cue.id,out var result))continue;
            if(cue.effects.style=="crescent" || cue.effects.style=="storm")Styled(cue,result,stage,frame,project.fps);
            else {Trail(cue,result,frame,project.fps);Impact(cue,result,(frame-result.impact)/(float)Math.Max(1,project.fps));}
        }
        bool layout=inkChanged;Count=0;vertices.Clear();var local=transform.worldToLocalMatrix;
        for(int i=0;i<streams.Count;i++){
            var s=streams[i];Count+=s.Count/(i<5?5:6);if(s.Count!=sizes[i])layout=true;sizes[i]=s.Count;
            foreach(var p in s)vertices.Add(local.MultiplyPoint3x4(p));
        }
        if(layout){Topology++;mesh.Clear();}
        display.enabled=vertices.Count>0;if(!display.enabled)return;
        Revision++;mesh.SetVertices(vertices);
        if(layout){
            mesh.subMeshCount=streams.Count;int baseIndex=0;
            for(int i=0;i<streams.Count;i++){
                triangles.Clear();int end=baseIndex+sizes[i];
                if(i<5){
                    for(int j=baseIndex;j<end;j+=5)for(int side=0;side<3;side++){
                        int a=j+2+side,b=j+2+(side+1)%3;
                        triangles.Add(j);triangles.Add(b);triangles.Add(a);triangles.Add(j+1);triangles.Add(a);triangles.Add(b);
                    }
                }else{
                    for(int j=baseIndex;j<end;j+=6)for(int side=0;side<3;side++){
                        int a=j+side,b=j+(side+1)%3;
                        triangles.Add(a);triangles.Add(b);triangles.Add(a+3);
                        triangles.Add(b);triangles.Add(b+3);triangles.Add(a+3);
                    }
                }
                mesh.SetTriangles(triangles,i,false);baseIndex=end;
            }
        }
        mesh.RecalculateNormals();
        if(paletteSlot>0){
            mesh.GetNormals(finalNormals);
            int at=0;for(int i=0;i<5;i++)at+=sizes[i];
            var toLocal=transform.localToWorldMatrix.transpose;
            foreach(var set in stripNormals)foreach(var n in set)finalNormals[at++]=toLocal.MultiplyVector(n).normalized;
            mesh.SetNormals(finalNormals);
        }
        mesh.RecalculateBounds();
    }
    void OnDestroy(){
        if(mesh!=null)Destroy(mesh);
        for(int i=5;i<inks.Count;i++)Destroy(inks[i]);
    }
}

