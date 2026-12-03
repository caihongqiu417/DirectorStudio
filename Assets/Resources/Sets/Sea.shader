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
  #include "SeaWaves.cginc"
  struct vin { float4 vertex:POSITION; };
  struct vout {float4 pos:SV_POSITION; float3 world:TEXCOORD0; float4 screen:TEXCOORD2; UNITY_FOG_COORDS(1)};
  sampler2D _Panorama,_WaveSlopes,_ReflectTex;float _SkyYaw,_SkyExposure,_AirMix;float4 _AirColor;float _DirectorCoastPhase,_DirectorCoastHalfWidth,_DirectorSeaPhase,_DirectorWind,_DirectorWet;float4 _DirectorSun,_DirectorHorizon,_Deep,_Shallow;
  vout vert(vin v){vout o; o.pos=UnityObjectToClipPos(v.vertex);o.world=mul(unity_ObjectToWorld,v.vertex).xyz;o.screen=ComputeScreenPos(o.pos);UNITY_TRANSFER_FOG(o,o.pos);return o;}
  fixed4 frag(vout i):SV_Target{
    float2 p=i.world.xz;float t=_DirectorSeaPhase;
    float dist=length(_WorldSpaceCameraPos-i.world);
    float fine=1-smoothstep(14,62,dist);
    float2 uv1,uv2;SeaWaveUV(p,t,uv1,uv2);
    float2 s1=tex2D(_WaveSlopes,uv1).rg*2-1;
    float2 s2=tex2D(_WaveSlopes,uv2).rg*2-1;
    float crest;
    float3 n=SeaWaveNormal(p,t,_DirectorWind,fine,s1,s2,crest);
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
    col+=pow(crest,9)*fine*.035;
    float foam=SeaFoam(p,t,_DirectorCoastPhase,_DirectorCoastHalfWidth,fine,s1,s2);
    col=lerp(col,lerp(_DirectorHorizon.rgb,float3(.91,.94,.91),.72),foam);
    fixed4 outCol=fixed4(col,1);UNITY_APPLY_FOG_COLOR(i.fogCoord,outCol,fixed4(skyLine,1));return outCol;
  }
  ENDCG
  }
 }
}
