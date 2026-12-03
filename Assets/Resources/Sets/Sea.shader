Shader "DirectorStudio/Sea"
{
 Properties { _Panorama("Environment panorama",2D)="gray"{} _WaveSlopes("Wave slopes",2D)="gray"{} _ReflectTex("Scene reflection",2D)="gray" {} _Deep("Deep water",Color)=(.09,.27,.31,1) _Shallow("Shallow water",Color)=(.21,.48,.48,1) }
 SubShader {
  Tags { "RenderType"="Opaque" } Cull Off
  Pass {
  CGPROGRAM
  #pragma vertex vert
  #pragma fragment frag
  #pragma multi_compile_fog
  #include "UnityCG.cginc"
  struct vin { float4 vertex:POSITION; };
  struct vout {float4 pos:SV_POSITION; float3 world:TEXCOORD0; float4 screen:TEXCOORD2; UNITY_FOG_COORDS(1)};
  sampler2D _Panorama,_WaveSlopes,_ReflectTex;float _SkyYaw,_SkyExposure,_AirMix;float4 _AirColor;float _DirectorCoastPhase;float _DirectorClock,_DirectorWind,_DirectorWet;float4 _DirectorSun,_DirectorHorizon,_Deep,_Shallow;
  vout vert(vin v){vout o; o.pos=UnityObjectToClipPos(v.vertex);o.world=mul(unity_ObjectToWorld,v.vertex).xyz;o.screen=ComputeScreenPos(o.pos);UNITY_TRANSFER_FOG(o,o.pos);return o;}
  fixed4 frag(vout i):SV_Target{
    float2 p=i.world.xz;float t=_DirectorClock*(.3+_DirectorWind);
    float dist=length(_WorldSpaceCameraPos-i.world);
    float fine=1-smoothstep(14,62,dist);
    float a=sin(dot(p,float2(.7,1.7))+t*.81+sin(p.x*.43)*.65);
    float b=sin(dot(p,float2(2.8,-1.3))-t*.95+sin(p.y*.82));
    float c=sin(p.x*5+p.y*8+t*2+sin(p.x*2.4+t));
    float3 n=normalize(float3((a*.047+b*.038+c*.019*fine)*(1+_DirectorWind),1,(b*.063-c*.027*fine)*(1+_DirectorWind)));
    float2 s1=tex2D(_WaveSlopes,p/13+float2(t*.006,t*.002)).rg*2-1;
    float2 s2=tex2D(_WaveSlopes,float2(p.x*.73+p.y*.68,p.y*.73-p.x*.68)/3.7+float2(-t*.013,t*.008)).rg*2-1;
    n=normalize(float3((s1.x*.85+s2.x*fine*.49)+n.x*.36,1,(s1.y*.85+s2.y*fine*.49)+n.z*.36));
    float3 v=normalize(_WorldSpaceCameraPos-i.world);
    float3 l=normalize(_DirectorSun.xyz);
    float fres=pow(1-saturate(dot(v,n)),3);
    float sh=.5+.5*sin(p.x*.28+p.y*.13+sin(p.x*.15));
    float3 base=lerp(_Deep.rgb,_Shallow.rgb,.15+sh*.45);
    float2 reflUV=i.screen.xy/i.screen.w+n.xz*(.011+.009*fine);
    float3 reflection=tex2D(_ReflectTex,clamp(reflUV,.002,.998)).rgb;
    float az=atan2(-v.x,-v.z)/(2*3.14159265);
    float3 sampled=tex2D(_Panorama,float2(frac(.5+az+_SkyYaw/360),.507)).rgb*_SkyExposure;
    float3 skyLine=saturate(sampled*(2.51*sampled+.03)/(sampled*(2.43*sampled+.59)+.14));
    #ifdef UNITY_COLORSPACE_GAMMA
      skyLine=LinearToGammaSpace(skyLine);
    #endif
    skyLine=lerp(skyLine,_AirColor.rgb,_AirMix);
    float3 col=lerp(base,reflection,saturate(.25+.67*fres));
    col=lerp(col,skyLine,smoothstep(26,115,dist)*.28);
    col+=pow(saturate(dot(reflect(-l,n),v)),100)*float3(.95,.76,.53)*(1-.7*_DirectorWet);
    col+=pow(saturate(b*.5+c*.5),9)*fine*.035;
    float coast=5.45+sin(p.x*.28+_DirectorCoastPhase)+.55*sin(p.x*.73-_DirectorCoastPhase)-.84;
    float depth=p.y-coast;
    float breaker=exp(-abs(depth-.21*sin(t*.45+p.x*.64)-s2.y*.74)*3.9);
    float lace=smoothstep(.25,.68,.48+s1.x*2+s2.y*2);
    float foam=saturate(breaker*lace*.77+exp(-abs(depth-1.05+sin(t*.43+p.x*.7)*.2)*4)*lace*.17)*fine;
    col=lerp(col,lerp(_DirectorHorizon.rgb,float3(.91,.94,.91),.72),foam);
    fixed4 outCol=fixed4(col,1);UNITY_APPLY_FOG_COLOR(i.fogCoord,outCol,fixed4(skyLine,1));return outCol;
  }
  ENDCG
  }
 }
}
