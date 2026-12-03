#include "UnityPBSLighting.cginc"
#include "FiberGGX.cginc"
sampler2D _AnisoMap;
float _AnisoStrength,_AnisoRotation,_AnisoHasMap;
struct SurfaceOutputFiber {
    fixed3 Albedo;float3 Normal;half3 Emission;half Metallic,Smoothness,Occlusion;fixed Alpha;
    float3 fiberT;float fiberStrength;
};
inline SurfaceOutputStandard FiberStandard(SurfaceOutputFiber s) {
    SurfaceOutputStandard o;o.Albedo=s.Albedo;o.Normal=s.Normal;o.Emission=s.Emission;
    o.Metallic=s.Metallic;o.Smoothness=s.Smoothness;o.Occlusion=s.Occlusion;o.Alpha=s.Alpha;
    return o;
}
void FiberFromMap(float2 uv,float signY,float3 t,float3 b,inout SurfaceOutputFiber s) {
    s.fiberStrength=0;s.fiberT=0;
    if(_AnisoStrength<=0)return;
    float3 map=_AnisoHasMap>.5?tex2D(_AnisoMap,uv).rgb:float3(1,.5,1);
    float2 dir=FiberDirection(map.rg,_AnisoRotation,signY);
    s.fiberT=t*dir.x+b*dir.y;
    s.fiberStrength=saturate(_AnisoStrength*map.b);
}
inline half4 LightingFiber(SurfaceOutputFiber s,half3 viewDir,UnityGI gi) {
    SurfaceOutputStandard std=FiberStandard(s);
    float3 n=normalize(s.Normal),t=s.fiberT-n*dot(s.fiberT,n);
    if(s.fiberStrength<=0 || dot(t,t)<1e-8)return LightingStandard(std,viewDir,gi);
    t=normalize(t);float3 b=cross(n,t),l=gi.light.dir,v=normalize(viewDir);
    float nv=dot(n,v),nl=dot(n,l);
    UnityGI ambient=gi;ambient.light.color=0;
    half4 result=LightingStandard(std,viewDir,ambient);
    if(nv<=0||nl<=0)return result;
    float3 h=normalize(l+v);
    float2 widths=FiberWidths(1-s.Smoothness,s.fiberStrength);
    float d=FiberD(float3(dot(t,h),dot(b,h),dot(n,h)),widths);
    float g=FiberG1(float3(dot(t,v),dot(b,v),nv),widths)*FiberG1(float3(dot(t,l),dot(b,l),nl),widths);
    half oneMinusReflectivity;half3 f0;
    half3 diff=DiffuseAndSpecularFromMetallic(s.Albedo,s.Metallic,f0,oneMinusReflectivity);
    float3 f=f0+(1-f0)*pow(1-saturate(dot(v,h)),5);
    // Unity 前向灯的 Lambert 项已按 pi 标定。路径追踪器另外使用辐射度单位。
    result.rgb+=(diff+3.14159265*f*d*g/max(1e-6,4*nv*nl))*gi.light.color*nl;
    return result;
}
inline void LightingFiber_GI(SurfaceOutputFiber s,UnityGIInput data,inout UnityGI gi) {
    LightingStandard_GI(FiberStandard(s),data,gi);
}
