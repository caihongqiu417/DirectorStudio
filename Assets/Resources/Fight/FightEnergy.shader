Shader "DirectorStudio/Fight Energy"
{
 // 带流动噪声的能量：刀光与剑气、法阵、光柱、火焰、放射线、冰锥、冲击环。形状由顶点参数选择，不用贴图。
 SubShader {
  Tags { "Queue"="Transparent+30" "RenderType"="Transparent" "IgnoreProjector"="True" }
  Blend One One ZWrite Off Cull Off Lighting Off Fog { Mode Off }
  Pass { CGPROGRAM
   #pragma vertex vert
   #pragma fragment frag
   #pragma target 3.0
   #include "UnityCG.cginc"
   struct appdata { float4 vertex:POSITION; float2 uv:TEXCOORD0; float4 color:TEXCOORD1; float4 shape:TEXCOORD2; };
   struct v2f { float4 pos:SV_POSITION; float2 uv:TEXCOORD0; float4 color:TEXCOORD1; float4 shape:TEXCOORD2; };
   v2f vert(appdata v){ v2f o; o.pos=UnityObjectToClipPos(v.vertex); o.uv=v.uv; o.color=v.color; o.shape=v.shape; return o; }
   float hash21(float2 p){ p=frac(p*float2(123.34,456.21)); p+=dot(p,p+45.32); return frac(p.x*p.y); }
   float noise(float2 p){ float2 i=floor(p),f=frac(p); f=f*f*(3-2*f);
     return lerp(lerp(hash21(i),hash21(i+float2(1,0)),f.x),lerp(hash21(i+float2(0,1)),hash21(i+float2(1,1)),f.x),f.y); }
   float fbm(float2 p){ return noise(p)*.5+noise(p*2.03+7.1)*.3+noise(p*4.1+3.7)*.2; }
   float ring(float r,float at,float w){ float d=(r-at)/w; return exp(-d*d); }
   float polygon(float2 p,float sides,float radius,float w,float turn){
     float a=atan2(p.y,p.x)+turn,slice=6.2831853/sides;
     float d=cos(floor(.5+a/slice)*slice-a)*length(p);
     float e=(d-radius)/w; return exp(-e*e);
   }
   half4 frag(v2f i):SV_Target {
     float2 uv=i.uv; float kind=round(i.shape.x),time=i.shape.y,seed=i.shape.z,erode=i.shape.w; float a=0;
     if(kind<.5){            // 0 刀光、剑气：靠外缘亮，尾部被噪声吃掉
       float edge=smoothstep(0,.18,uv.y)*(1-smoothstep(.72,1,uv.y))*(.45+.9*smoothstep(.25,.8,uv.y));
       float n=fbm(float2(uv.x*7-time*4+seed,uv.y*3+seed*1.7));
       a=saturate(edge*uv.x*1.9-(1-n)*(erode+(1-uv.x)*.9));
     }else if(kind<1.5){     // 1 法阵：同心环、一圈符文、两个反向旋转的三角
       float2 p=uv*2-1; float r=length(p),th=atan2(p.y,p.x);
       a=ring(r,.93,.012)+ring(r,.80,.007)+ring(r,.60,.006)+ring(r,.30,.01)*.8;
       float cell=floor((th+time*.5)*20/6.2831853),inside=frac((th+time*.5)*20/6.2831853);
       float band=smoothstep(.81,.83,r)*(1-smoothstep(.90,.92,r));
       a+=band*step(.4,hash21(float2(cell,seed)))*step(.18,inside)*step(inside,.82)*.7;
       a+=(polygon(p,3,.30,.012,time*.7)+polygon(p,3,.30,.012,-time*.7+3.14159))*.9*(1-smoothstep(.6,.62,r));
       a+=exp(-r*r*5)*.25;
       a*=(1-smoothstep(.96,1,r))*(.75+.25*sin(time*9+r*20));
     }else if(kind<2.5){     // 2 光柱：中心炽白，外层向上流动
       float c=(uv.x-.5); float n=fbm(float2(uv.x*5+seed,uv.y*6-time*7));
       a=exp(-c*c*38)*(.5+1.1*n)+exp(-c*c*420)*1.6;
       a*=smoothstep(0,.04,uv.y)*(1-smoothstep(.55,1,uv.y));
     }else if(kind<3.5){     // 3 火舌
       float n=fbm(float2(uv.x*3.2+seed,uv.y*3.2-time*2.8));
       float w=(1-uv.y)*.46; float d=abs(uv.x-.5)+(n-.5)*.22;
       a=(1-smoothstep(w*.35,w,d))*smoothstep(0,.12,uv.y)*(1-smoothstep(.5,1,uv.y+n*.35));
     }else if(kind<4.5){     // 4 放射线：从中心向外炸开的线，time 是炸开的进度
       float2 p=uv*2-1; float r=length(p),th=atan2(p.y,p.x);
       float rays=pow(noise(float2(th*9+seed,seed*3.1)),2.4)+pow(noise(float2(th*23+seed*2,1.7)),5)*1.4;
       a=rays*smoothstep(time*.8,time*.8+.2,r)*(1-smoothstep(.55+time*.4,1,r))*2.2+exp(-r*r*(30+time*200))*(1-time);
     }else if(kind<5.5){     // 5 冰锥：尖顶的晶体，棱边发亮
       float w=(1-uv.y)*.5,d=abs(uv.x-.5);
       float inside=1-smoothstep(w-.03,w,d);
       a=inside*(.3+.75*smoothstep(w-.2,w-.02,d)+.25*step(.5,uv.x)+.4*exp(-d*d*300));
       a*=smoothstep(0,.03,uv.y);
     }else{                  // 6 冲击环
       float2 p=uv*2-1; float r=length(p),th=atan2(p.y,p.x);
       a=ring(r,.8,.06)*(.55+.9*noise(float2(th*7+seed,time*3)))+ring(r,.8,.2)*.25;
     }
     a=saturate(a);
     // 主体保持元素本色，只有最亮的芯子发白
     float3 color=(i.color.rgb*a+float3(1,1,1)*pow(a,5)*.35)*i.color.a;
     return half4(color,1);
   } ENDCG }
 }
}
