Shader "DirectorStudio/Set Surface"
{
 Properties {
  _Color ("Pigment", Color) = (1,1,1,1)
  _MainTex ("Color", 2D) = "white" {}
  _NormalMap ("GL tangent normal", 2D) = "gray" {}
  _RoughMap ("Roughness", 2D) = "white" {}
  _OcclusionMap ("AO", 2D) = "white" {}
  _HeightMap ("Height", 2D) = "gray" {}
  _ShoreColor ("Tidal sand", 2D) = "white" {}
  _ShoreNormal ("Tidal sand normal", 2D) = "gray" {}
  _ShoreRough ("Tidal sand roughness", 2D) = "white" {}
  _TideBlend ("Tidal transition", Range(0,1)) = 0
  [Enum(UnityEngine.Rendering.CullMode)] _Cull ("Visible sides", Float) = 2
  _MapStrength ("Map strength", Range(0,1)) = 0
  _Roughness ("Base roughness", Range(0,1)) = 0.8
  _NormalStrength ("Normal strength", Range(0,1)) = 0.5
  _Metal ("Metalness", Range(0,1)) = 0
  _Glow ("Light emitted", Color) = (0,0,0,0)
  _WeatherResponse ("Wetness response", Range(0,1)) = 1
 }
 SubShader {
  Tags { "RenderType"="Opaque" } Cull [_Cull]
  CGPROGRAM
  #pragma surface surf Standard fullforwardshadows addshadow
  #pragma target 3.0
  sampler2D _MainTex, _NormalMap, _RoughMap,_OcclusionMap,_ShoreColor,_ShoreNormal,_ShoreRough,_HeightMap;float _TideBlend;
  fixed4 _Color, _Glow;
  half _MapStrength, _NormalStrength, _Roughness, _Metal, _WeatherResponse;
  float _DirectorWet;
  struct Input { float2 uv_MainTex; float3 worldPos; };
  void surf (Input IN, inout SurfaceOutputStandard o) {
    half3 color = tex2D(_MainTex, IN.uv_MainTex).rgb * _Color.rgb;
    half rough = lerp(_Roughness, tex2D(_RoughMap, IN.uv_MainTex).r, _MapStrength);
    half2 xy = (tex2D(_NormalMap, IN.uv_MainTex).rg * 2 - 1) * _MapStrength * _NormalStrength;
    if(_TideBlend>.5){
      float h=tex2D(_HeightMap,IN.uv_MainTex).r;
      float blend=saturate(.22 + .21*sin(IN.worldPos.x*.56+IN.worldPos.z*.7)+.28*(h-.5)-.043*IN.worldPos.z);
      color=lerp(color,tex2D(_ShoreColor,IN.uv_MainTex).rgb,blend);
      rough=lerp(rough,tex2D(_ShoreRough,IN.uv_MainTex).r,blend);
      xy=lerp(xy,(tex2D(_ShoreNormal,IN.uv_MainTex).rg*2-1)*.65,blend);
      float tideline=smoothstep(1,4.4,IN.worldPos.z+sin(IN.worldPos.x*.45));
      color*=1-tideline*.27;rough=lerp(rough,.34,tideline*.82);
    }
    o.Occlusion=lerp(1,tex2D(_OcclusionMap,IN.uv_MainTex).r,_MapStrength*.79);
    o.Normal = half3(xy, sqrt(saturate(1-dot(xy,xy))));
    half wet = _DirectorWet * _WeatherResponse;
    o.Albedo = color * (1 - 0.27 * wet);
    o.Metallic = _Metal;
    o.Smoothness = saturate(1 - rough + wet * rough * 0.52);
    o.Emission = _Glow.rgb;
    o.Alpha = 1;
  }
  ENDCG
 }
 Fallback "Diffuse"
}
