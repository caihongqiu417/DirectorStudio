Shader "DirectorStudio/Coastal Sky"
{
 Properties { _Panorama("Photographic environment",2D)="gray" {} _Photo("Photo",Float)=0 _SkyYaw("Yaw",Float)=0 _SkyExposure("Exposure",Float)=1 _Top("Zenith",Color)=(.2,.45,.64,1) _Horizon("Horizon",Color)=(.7,.8,.8,1) _SunTint("Sunlight",Color)=(1,.72,.4,1) }
 SubShader {
  Tags { "Queue"="Background" "RenderType"="Background" "PreviewType"="Skybox" }
  Cull Off ZWrite Off
  Pass {
  CGPROGRAM
  #pragma vertex vert
  #pragma fragment frag
  #include "UnityCG.cginc"
  struct vi { float4 vertex:POSITION; };
  struct vf { float4 pos:SV_POSITION; float3 dir:TEXCOORD0; };
  sampler2D _Panorama;float _Photo,_SkyYaw,_SkyExposure;float4 _Top,_Horizon,_SunTint;
  float _DirectorClock,_DirectorWind,_DirectorWet; float4 _DirectorSun;
  vf vert(vi i){vf o; o.pos=UnityObjectToClipPos(i.vertex); o.dir=i.vertex.xyz; return o;}
  float hash(float2 p){ return frac(sin(dot(p,float2(127.1,311.7)))*43758.5453); }
  float noise2(float2 p){ float2 i=floor(p), f=frac(p); f=f*f*(3-2*f); return lerp(lerp(hash(i),hash(i+float2(1,0)),f.x),lerp(hash(i+float2(0,1)),hash(i+1),f.x),f.y); }
  fixed4 frag(vf i):SV_Target{
    float3 d=normalize(i.dir);
    if(_Photo>.5){
      const float pi=3.14159265;
      float2 puv=float2(frac(.5+atan2(d.x,d.z)/(2*pi)+_SkyYaw/360),.5+asin(clamp(d.y,-1,1))/pi);
      float3 hdr=tex2D(_Panorama,puv).rgb*_SkyExposure;
      float3 color=saturate(hdr*(2.51*hdr+.03)/(hdr*(2.43*hdr+.59)+.14));
      #ifdef UNITY_COLORSPACE_GAMMA
       color=LinearToGammaSpace(color);
      #endif
      return fixed4(color,1);
    }
    float elev=saturate(d.y);
    float3 col=lerp(_Horizon.rgb,_Top.rgb,pow(elev,.54));
    float2 uv=d.xz/max(.09,d.y+.09)*.86 + float2(_DirectorClock*.002*_DirectorWind,0);
    float cloud=noise2(uv)*.54+noise2(uv*2.03+17)*.27+noise2(uv*4.1-8)*.13+noise2(uv*8.1)*.06;
    float cover=smoothstep(.48-.11*_DirectorWet,.70-.10*_DirectorWet,cloud)*smoothstep(-.015,.085,d.y);
    col=lerp(col,lerp(_Horizon.rgb,float3(.53,.58,.62),_DirectorWet),cover*.60);
    float facing=saturate(dot(d,normalize(_DirectorSun.xyz)));
    col+=_SunTint.rgb*(pow(facing,52)*.14+smoothstep(.99921,.99968,facing)*.8)*(1-cover*.9)*(1-.8*_DirectorWet);
    return fixed4(col,1);
  }
  ENDCG
  }
 }
}
