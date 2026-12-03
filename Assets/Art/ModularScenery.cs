using UnityEngine;
public sealed partial class SetDesigner
{
    // 构件为 2 米一跨，墙脚与地板顶面共用局部 y=0。窗台接点取实际木板的上前沿。
    void ModularPiece(SetGeometry g,string asset)
    {
        if(asset=="FloorTile")
        {
            for(int i=0;i<10;i++)g.Box(i%4==0?cutTimber:timber,V(-.9f+.2f*i,-.055f,0),V(.195f,.11f,2));
            foreach(float z in new[]{-.79f,.79f})g.Box(cutTimber,V(0,-.13f,z),V(1.98f,.04f,.13f));return;
        }
        if(asset=="Table")
        {
            for(int i=0;i<4;i++)g.Box(timber,V(0,.744f,-.279f+i*.186f),V(1.46f,.072f,.18f));
            foreach(float x in new[]{-.62f,.62f})foreach(float z in new[]{-.255f,.255f})g.Box(cutTimber,V(x,.36f,z),V(.085f,.72f,.085f));
            foreach(float z in new[]{-.27f,.27f})g.Box(cutTimber,V(0,.665f,z),V(1.32f,.1f,.065f));return;
        }
        foreach(float x in new[]{-.93f,.93f})g.Box(cutTimber,V(x,1.25f,0),V(.14f,2.5f,.19f));
        foreach(float y in new[]{.08f,2.43f})g.Box(cutTimber,V(0,y,0),V(1.82f,.14f,.17f));
        if(asset=="Wall")
        {
            for(int i=0;i<10;i++)g.Box(timber,V(-.774f+i*.172f,1.25f,0),V(.171f,2.26f,.082f));
            g.Beam(cutTimber,V(-.85f,.15f,-.063f),V(.85f,2.36f,-.063f),.086f,.052f);return;
        }
        var sill=PropSockets.For(asset)[3].position;float top=2.12f;
        for(int i=0;i<10;i++)
        {
            float x=-.774f+i*.172f;
            g.Box(timber,V(x,(sill.y-.07f)*.5f,0),V(.169f,sill.y-.07f,.092f));
            g.Box(timber,V(x,2.255f,0),V(.169f,.26f,.092f));
        }
        g.Box(cutTimber,V(0,sill.y-.035f,0),V(1.87f,.07f,-2*sill.z));
        g.Box(cutTimber,V(0,top,0),V(1.81f,.095f,.16f));
        foreach(float x in new[]{-.77f,.77f})g.Box(timber,V(x,(top+sill.y)*.5f,-.005f),V(.055f,top-sill.y,.11f));
        if(asset=="WindowShutters")
        {
            for(int i=0;i<8;i++)foreach(float x in new[]{-.56f,.56f}){
                float y=sill.y+.10f+i*.122f;g.Box(paint,V(x,y,.042f),V(.35f,.062f,.073f));}
            foreach(float x in new[]{-.383f,.383f})g.Box(cutTimber,V(x,(top+sill.y)*.5f,.04f),V(.045f,top-sill.y,.095f));
        }
    }
}
