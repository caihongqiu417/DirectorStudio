Shader "DirectorStudio/Imported GLB Alpha Blend"
{
 Properties {
  _AnisoStrength("Anisotropy",Range(0,1))=0
  _AnisoRotation("Direction (radians)",Float)=0
  _AnisoMap("Direction RG, strength B",2D)="white"{}
  [HideInInspector] _AnisoHasMap("Has direction map",Float)=0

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
  [Enum(UnityEngine.Rendering.CullMode)] _Cull("Cull mode",Float)=2
 }
 SubShader { Tags {"Queue"="Transparent" "RenderType"="Transparent"} Cull [_Cull]
  CGPROGRAM
  #pragma target 3.0
  #pragma surface surf Fiber fullforwardshadows alpha:fade
  #include "ImportedSurface.cginc"
  ENDCG
 }
 Fallback Off
}
