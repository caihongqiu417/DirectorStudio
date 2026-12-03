Shader "Director/FilmCharacter" {
 Properties {
  _AnisoStrength("Anisotropy",Range(0,1))=0
  _AnisoRotation("Direction (radians)",Float)=0
  _AnisoMap("Direction RG, strength B",2D)="white"{}
  [HideInInspector] _AnisoHasMap("Has direction map",Float)=0

  [HideInInspector] _SurfaceRole("0 generic, 1 skin, 2 iris, 3 hair",Float)=0
  _MainTex("Base color and opacity",2D)="white"{} _Color("Base tint",Color)=(1,1,1,1)
  [Normal] _BumpMap("Tangent-space normal",2D)="bump"{} _BumpScale("Normal weight",Float)=1
  _Metallic("Metallic",Range(0,1))=0 _Glossiness("Smoothness",Range(0,1))=.15
  _Cutoff("Opacity cutoff",Range(0,1))=0 _Cull("Cull mode",Float)=2
 }
 SubShader {
  Tags { "RenderType"="TransparentCutout" "Queue"="AlphaTest" }
  Cull [_Cull]
  CGPROGRAM
  #pragma surface surf Fiber fullforwardshadows addshadow
  #pragma target 3.0
  #include "../Sets/FiberLighting.cginc"
  sampler2D _MainTex,_BumpMap;fixed4 _Color;half _BumpScale,_Metallic,_Glossiness,_Cutoff;
  struct Input { float2 uv_MainTex;float2 uv_BumpMap;float3 worldNormal; INTERNAL_DATA };
  void surf(Input i,inout SurfaceOutputFiber o) {
    fixed4 color=tex2D(_MainTex,i.uv_MainTex)*_Color;
    clip(color.a-_Cutoff);o.Albedo=color.rgb;o.Alpha=color.a;
    o.Normal=UnpackScaleNormal(tex2D(_BumpMap,i.uv_BumpMap),_BumpScale);
    o.Metallic=_Metallic;o.Smoothness=_Glossiness;
    FiberFromMap(i.uv_MainTex,1,WorldNormalVector(i,float3(1,0,0)),WorldNormalVector(i,float3(0,1,0)),o);
  }
  ENDCG
 }
}
