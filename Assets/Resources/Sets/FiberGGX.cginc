#ifndef DIRECTOR_FIBER_GGX
#define DIRECTOR_FIBER_GGX
// 强度与角度来自 glTF KHR_materials_anisotropy；RG 给出切平面方向，B 控制局部强度。
float2 FiberDirection(float2 encoded,float rotation,float ySign)
{
    float2 d=encoded*2-1;
    d=dot(d,d)>1e-6 ? normalize(d) : float2(1,0);
    float cs=cos(rotation),sn=sin(rotation);
    return float2(cs*d.x-sn*d.y,(sn*d.x+cs*d.y)*ySign);
}
float2 FiberWidths(float roughness,float strength)
{
    float a=max(.001225,roughness*roughness);
    return float2(lerp(a,1.0,strength*strength),a);
}
float FiberD(float3 h,float2 widths)
{
    float3 e=float3(h.xy/widths,h.z);
    float q=dot(e,e);
    return 1.0/(3.14159265*widths.x*widths.y*q*q);
}
float FiberG1(float3 v,float2 widths)
{
    return 2*v.z/max(1e-8,v.z+length(float3(v.xy*widths,v.z)));
}
#endif
