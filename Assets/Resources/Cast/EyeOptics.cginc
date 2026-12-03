#ifndef DIRECTOR_EYE_OPTICS
#define DIRECTOR_EYE_OPTICS
// MakeHuman brown_eye 的两片虹膜中心，在 1024 原图上量取。UV 以左下为原点。
float FilmIrisWeight(float2 uv)
{
    float dist=min(distance(uv,float2(.285,.284)),distance(uv,float2(.701,.696)));
    return 1-smoothstep(.09,.136,dist);
}
// 根据三角形 UV 的实际米尺度，将进入眼表的视线向虹膜平面延伸。颜色与表面反光分别求值。
float2 FilmIrisUV(float2 uv,float3 n,float3 view,float3 edgeA,float3 edgeB,float2 uvA,float2 uvB,float depthMM,float ior)
{
    float weight=FilmIrisWeight(uv);
    float uvDet=uvA.x*uvB.y-uvA.y*uvB.x;
    if(weight<=0 || depthMM<=0 || abs(uvDet)<1e-10)return uv;
    float3 u=(edgeA*uvB.y-edgeB*uvA.y)/uvDet,v=(edgeB*uvA.x-edgeA*uvB.x)/uvDet;
    float uu=dot(u,u),vv=dot(v,v),uvDot=dot(u,v),det=uu*vv-uvDot*uvDot;
    if(det<1e-12)return uv;
    float3 ray=refract(-normalize(view),normalize(n),1/max(1.001,ior));
    float3 delta=(ray-n*dot(ray,n))*(depthMM*.001/max(.25,-dot(ray,n)));
    float x=dot(u,delta),y=dot(v,delta);
    float2 shift=float2(x*vv-y*uvDot,y*uu-x*uvDot)/det;
    return uv+weight*shift*min(1,.045/max(1e-7,length(shift)));
}
#endif

