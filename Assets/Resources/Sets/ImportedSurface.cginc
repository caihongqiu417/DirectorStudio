#include "FiberLighting.cginc"
  sampler2D _MainTex,_NormalMap,_GltfORM,_GltfAO,_GltfEmission;
  half4 _Color,_Glow;half _NormalStrength,_Roughness,_Metal,_OcclusionStrength,_Cutoff;
  half _IgnoreMeshColor;
  struct Input {float2 uv_MainTex;float4 color:COLOR;float3 worldNormal; INTERNAL_DATA};
  void surf(Input i,inout SurfaceOutputFiber o){
   half4 base=tex2D(_MainTex,i.uv_MainTex)*_Color*lerp(i.color,half4(1,1,1,1),_IgnoreMeshColor);clip(base.a-_Cutoff);
   half4 packed=tex2D(_GltfORM,i.uv_MainTex);o.Albedo=base.rgb;o.Metallic=packed.b*_Metal;o.Smoothness=1-packed.g*_Roughness;
   half3 normal=tex2D(_NormalMap,i.uv_MainTex).xyz*2-1;
   o.Normal=normalize(half3(normal.x*_NormalStrength,-normal.y*_NormalStrength,_NormalStrength==0?1:normal.z));
   o.Occlusion=lerp(1,tex2D(_GltfAO,i.uv_MainTex).r,_OcclusionStrength);
   o.Emission=tex2D(_GltfEmission,i.uv_MainTex).rgb*_Glow.rgb;o.Alpha=base.a;
   FiberFromMap(i.uv_MainTex,-1,WorldNormalVector(i,float3(1,0,0)),WorldNormalVector(i,float3(0,1,0)),o);
  }
