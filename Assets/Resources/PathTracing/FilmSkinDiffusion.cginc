// Burley 2015 式 (5)。在面积上乘 2πr 后，半径分布是 1/4 Exp(d) + 3/4 Exp(3d)。
struct SkinFootprint {float3 a,na,b,nb;float blend;};
float SkinProfile(float r,float distanceScale)
{
    r=max(r,.00001);return (exp(-r/distanceScale)+exp(-r/(3*distanceScale)))/r;
}
bool SkinPoint(float3 origin,float3 direction,float reach,int material,uint seed,out float3 hitPosition,out float3 hitNormal)
{
    int id;float depth;float3 bary;hitPosition=0;hitNormal=0;
    if(!Cast(origin,direction,reach,false,false,seed,id,depth,bary))return false;
    Tri tri=AtExposureTime(id);if((int)tri.meta.x!=material)return false;
    float3 raw=tri.na.xyz*bary.x+tri.nb.xyz*bary.y+tri.nc.xyz*bary.z;
    hitNormal=SafeUnit(raw,normalize(cross(tri.b.xyz-tri.a.xyz,tri.c.xyz-tri.a.xyz)));
    hitPosition=origin+direction*depth;
    // 双面网格有时会从背面命中同一张面片，不能把翻转的着色法线当成第二层组织。
    return dot(hitNormal,direction)<0;
}
SkinFootprint SkinArea(float3 p,Surface s,int material,float d,float3 variates,uint seed)
{
    float radius=-log(max(.00001,1-variates.x))*(variates.y<.25?d:3*d);
    float3 tangent,bitangent;Basis(s.geometric,tangent,bitangent);
    float phi=2*PI*variates.z;
    float3 center=p+min(18*d,radius)*(cos(phi)*tangent+sin(phi)*bitangent);
    float reach=max(.001,10*d);
    SkinFootprint fp;fp.a=p;fp.na=s.geometric;fp.b=p;fp.nb=s.geometric;fp.blend=0;
    float3 a,na,b,nb;
    bool foundA=SkinPoint(center+s.geometric*reach,-s.geometric,2*reach,material,seed,a,na);
    bool foundB=SkinPoint(center-s.geometric*reach,s.geometric,2*reach,material,seed,b,nb);
    if(foundA){fp.a=a;fp.na=na;}
    if(foundB && distance(b,fp.a)>.000075){
        float aWeight=SkinProfile(distance(fp.a,p),d);
        float bWeight=SkinProfile(distance(b,p),d);
        fp.b=b;fp.nb=nb;fp.blend=bWeight/max(1e-8,aWeight+bWeight);
    }
    return fp;
}
// 在皮肤另一点重新测入射光、距离和遮挡。结果为漫反射的余弦与球灯几何权重。
float SkinIrradiance(float3 p,float3 n,LightData lamp,float2 xi,uint seed)
{
    float3 l;float limit,weight;
    if(!LampAt(lamp,p,xi,l,limit,weight))return 0;
    float cosine=saturate(dot(n,l));if(cosine<=0 || !Visible(p,n,l,limit,seed))return 0;
    return cosine*weight;
}
float3 DiffuseTerm(Surface s,float3 v,float3 l)
{
    if(dot(s.normal,v)<=0 || dot(s.geometric,l)<=0)return 0;
    float vh=saturate(dot(v,SafeUnit(v+l,s.normal)));
    return (1-Fresnel(s.f0,vh))*(1-s.metal)*s.color*saturate(dot(s.normal,l))/PI;
}

float SkinLamp(SkinFootprint fp,LightData lamp,float2 xi,uint seed)
{
    float nearLight=SkinIrradiance(fp.a,fp.na,lamp,xi,seed);
    float farLight=fp.blend>0?SkinIrradiance(fp.b,fp.nb,lamp,xi,seed):0;
    return lerp(nearLight,farLight,fp.blend);
}

