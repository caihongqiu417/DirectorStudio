Shader "DirectorStudio/Fight Smoke"
{
 Properties { _MainTex ("Shapes", 2D) = "white" {} }
 SubShader {
  Tags { "Queue"="Transparent+10" "RenderType"="Transparent" "IgnoreProjector"="True" }
  Blend SrcAlpha OneMinusSrcAlpha ZWrite Off Cull Off Lighting Off Offset -1,-1
  Pass { CGPROGRAM
   #pragma vertex vert
   #pragma fragment frag
   #include "UnityCG.cginc"
   sampler2D _MainTex;
   struct appdata { float4 vertex:POSITION; float2 uv:TEXCOORD0; float4 color:TEXCOORD1; };
   struct v2f { float4 pos:SV_POSITION; float2 uv:TEXCOORD0; float4 color:TEXCOORD1; };
   v2f vert(appdata v){ v2f o; o.pos=UnityObjectToClipPos(v.vertex); o.uv=v.uv; o.color=v.color; return o; }
   half4 frag(v2f i):SV_Target { half a=tex2D(_MainTex,i.uv).r; return half4(i.color.rgb,saturate(a*i.color.a)); }
   ENDCG }
 }
}
