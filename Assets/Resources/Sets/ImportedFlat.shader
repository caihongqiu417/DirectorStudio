Shader "DirectorStudio/Imported GLB Unlit"
{
 Properties {
  _Color("Base color",Color)=(1,1,1,1)
  _MainTex("Base color",2D)="white"{}
  _NormalMap("Tangent-space normal",2D)="bump"{}
  _GltfORM("R: AO, G: roughness, B: metallic",2D)="white"{}
  _GltfAO("Occlusion",2D)="white"{}
  _GltfEmission("Emissive color",2D)="white"{}
  _Glow("Emission factor",Color)=(0,0,0,1)
  _NormalStrength("Normal strength",Float)=0
  _Roughness("Roughness",Float)=1
  _Metal("Metallic",Float)=1
  _OcclusionStrength("Occlusion strength",Float)=1
  _Cutoff("Alpha mask threshold",Float)=-1
  [HideInInspector] _GltfBlend("Alpha blend",Float)=0
  [HideInInspector] _GltfUnlit("Unlit",Float)=0
  [HideInInspector] _IgnoreMeshColor("Ignore vertex color",Float)=0
  [HideInInspector] _SrcBlend("Source Blend",Int)=1
  [HideInInspector] _DstBlend("Destination Blend",Int)=0
  [HideInInspector] _DepthWrite("Depth Write",Int)=1
  [Enum(UnityEngine.Rendering.CullMode)] _Cull("Cull mode",Float)=2
 }
 SubShader { Tags {"RenderType"="Opaque"} Cull [_Cull] Blend [_SrcBlend] [_DstBlend] ZWrite [_DepthWrite]
  Pass {
   CGPROGRAM
   #pragma vertex vert
   #pragma fragment frag
   #include "UnityCG.cginc"
   sampler2D _MainTex;float4 _MainTex_ST,_Color;float _Cutoff,_IgnoreMeshColor;
   struct Vertex {float4 position:POSITION;float2 uv:TEXCOORD0;float4 color:COLOR;};
   struct Varying {float4 position:SV_POSITION;float2 uv:TEXCOORD0;float4 color:COLOR;};
   Varying vert(Vertex v){Varying o;o.position=UnityObjectToClipPos(v.position);o.uv=TRANSFORM_TEX(v.uv,_MainTex);o.color=lerp(v.color,1,_IgnoreMeshColor);return o;}
   half4 frag(Varying i):SV_Target{half4 c=tex2D(_MainTex,i.uv)*_Color*i.color;clip(c.a-_Cutoff);return c;}
   ENDCG
  }
 }
 Fallback Off
}
