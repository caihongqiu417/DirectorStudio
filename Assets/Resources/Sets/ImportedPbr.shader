Shader "DirectorStudio/Imported GLB PBR"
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
  [Enum(UnityEngine.Rendering.CullMode)] _Cull("Cull mode",Float)=2
 }
 SubShader { Tags {"RenderType"="Opaque"} Cull [_Cull]
  CGPROGRAM
  #pragma target 3.0
  #pragma surface surf Standard fullforwardshadows addshadow
  sampler2D _MainTex,_NormalMap,_GltfORM,_GltfAO,_GltfEmission;
  half4 _Color,_Glow;half _NormalStrength,_Roughness,_Metal,_OcclusionStrength,_Cutoff;
  struct Input {float2 uv_MainTex;};
  void surf(Input i,inout SurfaceOutputStandard o){
   half4 base=tex2D(_MainTex,i.uv_MainTex)*_Color;clip(base.a-_Cutoff);
   half4 packed=tex2D(_GltfORM,i.uv_MainTex);o.Albedo=base.rgb;o.Metallic=packed.b*_Metal;o.Smoothness=1-packed.g*_Roughness;
   half3 normal=tex2D(_NormalMap,i.uv_MainTex).xyz*2-1;
   o.Normal=normalize(half3(normal.x*_NormalStrength,-normal.y*_NormalStrength,_NormalStrength==0?1:normal.z));
   o.Occlusion=lerp(1,tex2D(_GltfAO,i.uv_MainTex).r,_OcclusionStrength);
   o.Emission=tex2D(_GltfEmission,i.uv_MainTex).rgb*_Glow.rgb;o.Alpha=base.a;
  }
  ENDCG
 }
 Fallback "Diffuse"
}
