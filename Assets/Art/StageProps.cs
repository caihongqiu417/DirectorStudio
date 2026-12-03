using UnityEngine;

public sealed partial class SetDesigner
{
    void AddProp(SetGeometry g,string asset)
    {
        switch(asset)
        {
            case "Crate": Crate(g,Vector3.zero,1f);break;
            case "Bench": Bench(g,Vector3.zero,1);break;
            case "Boat": Boat(g,Vector3.zero,0,1,true);break;
            case "Wall":case "WindowWall":case "WindowShutters":case "FloorTile":case "Table":ModularPiece(g,asset);break;
        }
    }

    void Crate(SetGeometry g,Vector3 p,float k)
    {
        g.Box(timber,p+V(0,.35f,0)*k,V(.87f,.7f,.68f)*k);
        for(int side=-1;side<=1;side+=2)
        {
            float z=side*.354f;
            foreach(float x in new[]{-.36f,.36f})g.Box(cutTimber,p+V(x,.35f,z)*k,V(.08f,.72f,.045f)*k);
            foreach(float y in new[]{.065f,.638f})g.Box(cutTimber,p+V(0,y,z)*k,V(.88f,.074f,.048f)*k);
            g.Beam(cutTimber,p+V(-.34f,.13f,z+side*.018f)*k,p+V(.34f,.58f,z+side*.018f)*k,.07f*k,.029f*k);
        }
    }
    void Bench(SetGeometry g,Vector3 p,float k)
    {
        foreach(float z in new[]{-.12f,.12f})g.Box(timber,p+V(0,.45f,z)*k,V(1.58f,.10f,.22f)*k);
        foreach(float x in new[]{-.58f,.58f})
        {
            g.Box(cutTimber,p+V(x,.235f,0)*k,V(.11f,.43f,.41f)*k);
            g.Box(cutTimber,p+V(x,.40f,0)*k,V(.16f,.075f,.52f)*k);
        }
        g.Box(cutTimber,p+V(0,.23f,0)*k,V(1.2f,.065f,.07f)*k);
    }

    void Dock(SetGeometry g)
    {
        float x=3.55f;
        g.Box(timber,V(x,-.105f,7.45f),V(1.74f,.21f,7.1f));
        foreach(float px in new[]{x-.76f,x+.76f})g.Box(cutTimber,V(px,-.23f,7.45f),V(.15f,.21f,7.5f));
        for(int i=0;i<5;i++)
        {
            float z=4.1f+i*1.66f;
            foreach(float px in new[]{x-.87f,x+.87f})
            {
                float y=.42f+(i%2)*.16f;
                g.Post(timber,V(px,-1.45f,z),V(px,y,z),.113f,.096f,9);
                for(int coil=0;coil<2;coil++) g.Post(rope,V(px,y-.13f+coil*.038f,z),V(px,y-.10f+coil*.038f,z),.113f,.113f,9);
                if(i>0 && px>x)g.Rope(rope,V(px,.32f+(1-i%2)*.16f,z-1.66f),V(px,y-.09f,z),.026f,.14f);
            }
        }
        Crate(g,V(x+.37f,0,6.3f),.72f);
        g.Rope(rope,V(x-.86f,.30f,9.04f),V(1.66f,-.17f,9.78f),.021f,.28f);
    }

    void Boat(SetGeometry g,Vector3 p,float yaw,float k,bool rig)
    {
        var rot=Quaternion.Euler(0,yaw,0);
        Vector3 P(float x,float y,float z)=>p+rot*V(x*k,y*k,z*k);
        const int sections=10;var prevL=Vector3.zero;var prevR=Vector3.zero;var prevK=Vector3.zero;var prevIL=Vector3.zero;var prevIR=Vector3.zero;
        for(int i=0;i<=sections;i++)
        {
            float t=i/(float)sections,z=(t-.5f)*3.92f;
            float w=.63f*Mathf.Pow(Mathf.Max(0,Mathf.Sin(t*Mathf.PI)),.66f)+.033f;
            float y=.47f+Mathf.Pow(Mathf.Abs(t*2-1),2.6f)*.30f;
            Vector3 left=P(-w,y,z),right=P(w,y,z),keel=P(0,-.02f,z),il=P(-w*.83f,.29f,z),ir=P(w*.83f,.29f,z);
            if(i>0)
            {
                g.Quad(paint,prevK,keel,left,prevL);g.Quad(timber,prevR,right,keel,prevK);
                g.Quad(timber,prevL,left,il,prevIL);g.Quad(timber,prevIR,ir,right,prevR);g.Quad(cutTimber,prevIL,il,ir,prevIR);
                g.Beam(cutTimber,prevL,left,.063f*k,.066f*k);g.Beam(cutTimber,prevR,right,.063f*k,.066f*k);
            }
            if(i==3||i==6||i==7)g.Beam(timber,P(-w*.93f,.41f,z),P(w*.93f,.41f,z),.066f*k,.21f*k);
            prevL=left;prevR=right;prevK=keel;prevIL=il;prevIR=ir;
        }
        if(!rig)return;
        g.Post(timber,P(0,.3f,-.25f),P(-.09f,4.48f,-.22f),.059f*k,.028f*k);
        g.Rope(rope,P(-.09f,4.27f,-.22f),P(0,.70f,1.91f),.016f*k,.07f*k);
        g.Rope(rope,P(-.09f,4.27f,-.22f),P(0,.69f,-1.89f),.014f*k,.07f*k);
        Vector3 Sail(float u,float v)
        {
            float lower=Mathf.Lerp(.83f,1.11f,u),upper=Mathf.Lerp(3.15f,4.07f,u);
            float z=Mathf.Lerp(-.55f,1.56f-.37f*v,u);
            return P(-.08f-.30f*Mathf.Sin(u*Mathf.PI)*Mathf.Sin(v*Mathf.PI),Mathf.Lerp(lower,upper,v),z);
        }
        for(int j=0;j<6;j++)
        {
            float v=j/6f,v2=(j+1)/6f;
            for(int i=0;i<4;i++)
            {
                float u=i*.25f,u2=(i+1)*.25f;Vector3 a=Sail(u,v),b=Sail(u2,v),c=Sail(u2,v2),d=Sail(u,v2);
                g.Quad(sail,a,b,c,d);g.Beam(cutTimber,a,b,.026f*k,.022f*k);
            }
        }
        g.Beam(cutTimber,Sail(0,1),Sail(1,1),.041f*k,.041f*k);
    }

    void Harbor(SetGeometry g)
    {
        Vector3 post=V(-4.60f,0,2.82f);
        g.Post(timber,post+V(0,-.15f,0),post+V(0,3.05f,0),.13f,.104f,8);
        g.Beam(cutTimber,post+V(-.13f,2.88f,0),post+V(.66f,2.88f,0),.12f,.13f);
        g.Beam(cutTimber,post+V(0,2.47f,0),post+V(.39f,2.86f,0),.058f,.07f);
        g.Rope(iron,post+V(.49f,2.83f,0),post+V(.49f,2.66f,0),.016f,0);
        var a=V(6.3f,2.8f,1.1f);var b=V(10.3f,2.65f,.72f);var c=V(9.9f,2.25f,4.28f);var d=V(6.1f,2.45f,4.55f);
        foreach(Vector3 p in new[]{a,b,c,d})g.Post(timber,V(p.x,-.37f,p.z),p+Vector3.up*.1f,.075f,.061f);
        var mid=(a+b+c+d)*.25f-Vector3.up*.22f;
        foreach(var edge in new[]{new[]{a,b},new[]{b,c},new[]{c,d},new[]{d,a}})
        {
            g.Tri(canvas,edge[0],edge[1],mid);
            g.Rope(rope,edge[0],edge[1],.021f,.10f);
        }
        Bench(g,V(7.2f,0,2.55f),1);Crate(g,V(6.9f,0,3.26f),1);Crate(g,V(6.74f,.70f,3.28f),.65f);
    }

    void Cabin(SetGeometry g)
    {
        g.Box(timber,V(0,-.09f,-.62f),V(8.4f,.18f,8.8f));
        // 窗台以下是实墙。中央与两侧开口让取景器能从屋内看见海、船和山脊。
        g.Box(timber,V(0,.43f,3.72f),V(8.4f,.86f,.21f));
        foreach(float x in new[]{-4.1f,4.1f})
        {
            g.Box(timber,V(x,1.39f,.88f),V(.19f,2.77f,5.6f));
            foreach(float z in new[]{-2.0f,1.2f,3.72f})
                g.Box(cutTimber,V(x,1.63f,z),V(.22f,3.26f,.22f));
            g.Beam(timber,V(x,3.07f,3.77f),V(0,4.12f,3.77f),.16f,.21f);
        }
        foreach(float x in new[]{-3.98f,-2.85f,1.96f,3.98f})g.Box(cutTimber,V(x,1.68f,3.65f),V(.18f,3.36f,.25f));
        g.Box(timber,V(0,3.12f,3.71f),V(8.4f,.55f,.23f));
        g.Box(cutTimber,V(0,.90f,3.63f),V(8.5f,.11f,.37f));
        g.Box(cutTimber,V(0,2.83f,3.64f),V(8.48f,.13f,.3f));
        for(int i=0;i<4;i++)
        {
            float z=3.72f-i*2.13f;
            g.Beam(cutTimber,V(-4.3f,3.03f,z),V(0,4.18f,z),.2f,.20f);
            g.Beam(cutTimber,V(0,4.18f,z),V(4.30f,3.03f,z),.2f,.20f);
        }
        g.Beam(timber,V(0,4.1f,-3.6f),V(0,4.1f,4.6f),.24f,.28f);
        foreach(float x in new[]{-1,1})
        {
            Vector3 a=V(0,4.22f,-3.55f),b=V(x*4.5f,3.0f,-3.55f),c=V(x*4.5f,3f,4.67f),d=V(0,4.22f,4.67f);
            g.Quad(timber,a,b,c,d);g.Quad(timber,d,c,b,a);
        }
        for(int i=0;i<5;i++)
        {
            float x=-3.91f+i*.20f;
            g.Box(paint,V(x,1.92f,3.67f),V(.145f,1.87f,.11f));
        }
        g.Rope(rope,V(2.49f,3.42f,1.1f),V(2.49f,2.95f,1.1f),.019f,0);
        Bench(g,V(2.9f,0,2.83f),1);Crate(g,V(-3.28f,0,-.43f),1);Crate(g,V(-3.32f,.71f,-.42f),.64f);
    }
}
