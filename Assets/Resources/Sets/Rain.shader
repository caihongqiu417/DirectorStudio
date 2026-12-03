Shader "DirectorStudio/Stage Rain"
{
 SubShader {
  Tags { "Queue"="Transparent+5" "RenderType"="Transparent" }
  Blend SrcAlpha OneMinusSrcAlpha Cull Off ZWrite Off
  Pass {
  CGPROGRAM
  #pragma vertex vert
  #pragma fragment frag
  #include "UnityCG.cginc"
  struct vi {float4 v:POSITION;float2 uv:TEXCOORD0;float2 variation:TEXCOORD1;};
  struct vo {float4 pos:SV_POSITION;float fade:TEXCOORD0;};
  float4 _DirectorRainLight;float _DirectorRainHalfWidth;
  vo vert(vi i){
   float3 p=mul(unity_ObjectToWorld,i.v).xyz;
   p+=normalize(UNITY_MATRIX_V[0].xyz)*i.uv.x*_DirectorRainHalfWidth;
   vo o;o.pos=mul(UNITY_MATRIX_VP,float4(p,1));o.fade=i.variation.x;
   return o;
  }
  fixed4 frag(vo i):SV_Target {return float4(_DirectorRainLight.rgb,i.fade);}
  ENDCG
  }
 }
}
