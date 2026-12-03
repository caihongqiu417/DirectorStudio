Shader "Director/FilmEye" {
 Properties {
  _MainTex("Iris, sclera and coverage",2D)="white"{} _Color("Base tint",Color)=(1,1,1,1)
  _Cutoff("Source alpha cutoff",Range(0,1))=.48 _Cull("Cull",Float)=0
  _SurfaceRole("Iris role",Float)=2 _EyeLayer("Eye surface",Float)=1
  _IrisDepthMM("Iris depth in mm",Range(0,2.5))=1.3
  _CorneaIOR("Surface IOR",Float)=1.376 _CorneaRoughness("Eye surface roughness",Range(.06,.5))=.16
  _Glossiness("Plain eye smoothness",Range(0,1))=.51
 }
 SubShader {
  Tags {"RenderType"="TransparentCutout" "Queue"="AlphaTest"}
  Cull [_Cull]
  CGPROGRAM
  #pragma surface surf StandardSpecular fullforwardshadows addshadow
  #pragma target 3.0
  #include "EyeOptics.cginc"
  sampler2D _MainTex;half4 _Color;half _Cutoff,_EyeLayer,_IrisDepthMM,_CorneaIOR,_CorneaRoughness,_Glossiness;
  struct Input {float2 uv_MainTex;float3 worldPos;float3 worldNormal;};
  void surf(Input i,inout SurfaceOutputStandardSpecular o){
    float2 uv=i.uv_MainTex;
    float alpha=tex2D(_MainTex,uv).a;clip(alpha-_Cutoff);
    float3 n=normalize(i.worldNormal);
    float2 iris=FilmIrisUV(uv,n,_WorldSpaceCameraPos-i.worldPos,ddx(i.worldPos),ddy(i.worldPos),ddx(uv),ddy(uv),_IrisDepthMM*_EyeLayer,_CorneaIOR);
    o.Albedo=tex2D(_MainTex,iris).rgb*_Color.rgb;o.Alpha=alpha;o.Occlusion=1;
    float f=(_CorneaIOR-1)/(_CorneaIOR+1);
    o.Specular=lerp(.04,f*f,_EyeLayer);
    o.Smoothness=lerp(_Glossiness,1-_CorneaRoughness,_EyeLayer);
  }
  ENDCG
 }
}

