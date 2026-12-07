using System.Collections.Generic;
using UnityEngine;

/* 「演武台」：石板广场、台阶、朱漆牌楼和成排的灯。几何和贴图都在客户端内生成，不带外部素材。 */
public sealed partial class SetDesigner
{
    Material arenaStone,arenaStep,arenaLacquer,arenaRoof,arenaTrim,arenaPaper,arenaEmber;
    Texture2D arenaTiles;

    Material ArenaMaterial(string name,Color color,float rough,float metal=0)
    {
        var m=Own(surface,name);m.SetColor("_Color",color);m.SetFloat("_Roughness",rough);m.SetFloat("_Metal",metal);return m;
    }
    void PrepareArena()
    {
        if(arenaStone!=null)return;
        const int size=512,cells=4;arenaTiles=new Texture2D(size,size,TextureFormat.RGBA32,true);
        var pixels=new Color32[size*size];var random=new System.Random(7);
        var shade=new float[cells*cells];for(int i=0;i<shade.Length;i++)shade[i]=.78f+.22f*(float)random.NextDouble();
        for(int y=0;y<size;y++)for(int x=0;x<size;x++){
            int cx=x*cells/size,cy=y*cells/size;float fx=(x*cells%size)/(float)size,fy=(y*cells%size)/(float)size;
            float edge=Mathf.Min(Mathf.Min(fx,1-fx),Mathf.Min(fy,1-fy));
            float joint=Mathf.SmoothStep(0,1,Mathf.InverseLerp(.006f,.03f,edge));
            float grain=.92f+.08f*Mathf.PerlinNoise(x*.045f,y*.045f)+.05f*Mathf.PerlinNoise(x*.21f+9,y*.21f);
            float v=Mathf.Clamp01(shade[cy*cells+cx]*grain*Mathf.Lerp(.42f,1,joint));
            byte b=(byte)(v*255);pixels[y*size+x]=new Color32(b,b,b,255);
        }
        arenaTiles.SetPixels32(pixels);arenaTiles.Apply(true,true);materialsTextures.Add(arenaTiles);
        arenaStone=ArenaMaterial("演武台石板",new Color(.10f,.105f,.125f),.6f);arenaStone.SetTexture("_MainTex",arenaTiles);
        arenaStep=ArenaMaterial("台阶青石",new Color(.10f,.105f,.12f),.68f);arenaStep.SetTexture("_MainTex",arenaTiles);
        arenaLacquer=ArenaMaterial("朱漆立柱",new Color(.42f,.07f,.05f),.34f);
        arenaRoof=ArenaMaterial("乌瓦",new Color(.06f,.07f,.09f),.5f);
        arenaTrim=ArenaMaterial("鎏金饰件",new Color(.72f,.52f,.2f),.32f,.9f);
        arenaPaper=ArenaMaterial("灯罩",new Color(.95f,.72f,.42f),.6f);arenaPaper.SetColor("_Glow",new Color(1.5f,.68f,.2f));arenaPaper.SetFloat("_WeatherResponse",0);
        arenaEmber=ArenaMaterial("炭火",new Color(1,.45f,.12f),.8f);arenaEmber.SetColor("_Glow",new Color(2.2f,.7f,.12f));arenaEmber.SetFloat("_WeatherResponse",0);
    }
    readonly List<Texture2D> materialsTextures=new List<Texture2D>();

    void Arena(int seed)
    {
        PrepareArena();QualitySettings.pixelLightCount=Mathf.Max(QualitySettings.pixelLightCount,10);
        var g=new SetGeometry();
        g.Box(arenaStone,V(0,-.3f,0),V(70,.6f,70));
        // 后方三级台阶和平台
        for(int i=0;i<3;i++)g.Box(arenaStep,V(0,.09f+.18f*i,7.6f+.5f*i+10),V(26,.18f,20+0));
        g.Box(arenaStep,V(0,.27f,19.5f),V(26,.54f,21));
        // 牌楼
        foreach(float x in new[]{-4.2f,4.2f}){
            g.Box(arenaStep,V(x,.84f,11.5f),V(1.0f,.6f,1.0f));
            g.Post(arenaLacquer,V(x,1.1f,11.5f),V(x,5.6f,11.5f),.3f,.27f,12);
            g.Box(arenaTrim,V(x,5.15f,11.5f),V(.72f,.14f,.72f));
        }
        g.Box(arenaLacquer,V(0,5.45f,11.5f),V(10.4f,.42f,.5f));g.Box(arenaLacquer,V(0,4.75f,11.5f),V(9.0f,.3f,.36f));
        g.Box(arenaTrim,V(0,5.1f,11.22f),V(2.6f,.5f,.06f));
        g.Box(arenaRoof,V(0,5.95f,11.5f),V(12.6f,.22f,2.6f));g.Box(arenaRoof,V(0,6.2f,11.5f),V(11,.2f,1.5f));
        g.Box(arenaRoof,V(-6.5f,6.08f,11.5f),V(1.2f,.16f,2.2f),Quaternion.Euler(0,0,16));g.Box(arenaRoof,V(6.5f,6.08f,11.5f),V(1.2f,.16f,2.2f),Quaternion.Euler(0,0,-16));
        // 两侧的柱廊与远墙
        foreach(float x in new[]{-9.5f,9.5f})for(int i=0;i<5;i++){
            float z=-6+i*4.2f;
            g.Box(arenaStep,V(x,.25f,z),V(.8f,.5f,.8f));g.Post(arenaLacquer,V(x,.5f,z),V(x,4.2f,z),.22f,.2f,10);
            g.Box(arenaRoof,V(x,4.35f,z),V(1.5f,.2f,1.5f));
            if(i<4)g.Box(arenaLacquer,V(x,3.9f,z+2.1f),V(.2f,.26f,4.2f));
        }
        g.Box(arenaStep,V(0,3.2f,30),V(70,7.6f,1));g.Box(arenaRoof,V(0,7.1f,29.8f),V(70,.3f,1.8f));
        g.Box(arenaStep,V(-22,2.4f,6),V(1,6,60));g.Box(arenaStep,V(22,2.4f,6),V(1,6,60));
        g.Build(Child(stageRoot,"演武台"),stageMeshes);

        // 灯：柱上挂灯、场边石灯、平台火盆
        var lamps=new SetGeometry();
        void Hanging(Vector3 at){
            lamps.Box(arenaRoof,at+V(0,.2f,0),V(.3f,.05f,.3f));lamps.Box(arenaPaper,at,V(.26f,.34f,.26f));lamps.Box(arenaRoof,at-V(0,.2f,0),V(.3f,.05f,.3f));
            Lamp(stageRoot,at,7.5f,1.0f);
        }
        void StoneLamp(Vector3 at){
            lamps.Box(arenaStep,at+V(0,.12f,0),V(.5f,.24f,.5f));lamps.Post(arenaStep,at+V(0,.24f,0),at+V(0,.95f,0),.1f,.09f,8);
            lamps.Box(arenaStep,at+V(0,1.0f,0),V(.42f,.08f,.42f));lamps.Box(arenaPaper,at+V(0,1.2f,0),V(.28f,.3f,.28f));
            lamps.Box(arenaRoof,at+V(0,1.42f,0),V(.56f,.1f,.56f));
            Lamp(stageRoot,at+V(0,1.2f,0),6.5f,1.1f);
        }
        void Brazier(Vector3 at){
            lamps.Post(arenaRoof,at,at+V(0,.7f,0),.12f,.3f,10);lamps.Post(arenaEmber,at+V(0,.68f,0),at+V(0,.74f,0),.27f,.25f,10);
            var l=Lamp(stageRoot,at+V(0,1.0f,0),9,1.6f);l.color=new Color(1,.5f,.2f);
        }
        foreach(float x in new[]{-9.5f,9.5f})for(int i=0;i<5;i+=2)Hanging(V(x*.93f,3.2f,-6+i*4.2f));
        Hanging(V(-2.2f,4.2f,11.2f));Hanging(V(2.2f,4.2f,11.2f));
        foreach(float x in new[]{-6.4f,6.4f}){StoneLamp(V(x,0,5.6f));StoneLamp(V(x,0,-4.5f));}
        Brazier(V(-2.9f,.54f,9.6f));Brazier(V(2.9f,.54f,9.6f));
        lamps.Build(Child(stageRoot,"灯火"),stageMeshes);
    }
}
