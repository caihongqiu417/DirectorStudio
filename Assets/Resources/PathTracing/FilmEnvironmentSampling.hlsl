// 经纬全景的质量树按格保存亮度积分。采样和反查均使用每立体角的概率密度。
StructuredBuffer<float> _EnvTree;
int _EnvWidth,_EnvHeight,_UseEnvironmentSampling;
float2 SkyUV(float3 d)
{
    return float2(frac(.5+(atan2(d.x,d.z)+radians(_EnvYaw))/(2*PI)),.5+asin(clamp(d.y,-1,1))/PI);
}
float SkyCellArea(int row)
{
    return (4*PI/_EnvWidth)*sin(PI*(row+.5)/_EnvHeight)*sin(.5*PI/_EnvHeight);
}
float MapProposal(float3 d)
{
    float2 uv=SkyUV(d);
    int2 ij=min(int2(uv*int2(_EnvWidth,_EnvHeight)),int2(_EnvWidth-1,_EnvHeight-1));
    int leaf=_EnvWidth*_EnvHeight+ij.y*_EnvWidth+ij.x;
    return _EnvTree[leaf]/(_EnvTree[1]*SkyCellArea(ij.y));
}
bool HasMapProposal()
{
    return _UseEnvironmentSampling!=0 && _EnvTree[1]>0;
}
float SkyPdf(float3 n,float3 d)
{
    float cosPdf=saturate(dot(n,d))/PI;
    if(!HasMapProposal())return cosPdf;
    // 保留少量余弦采样，可以照顾背光面、宽广暗区与双线性滤波后的图像边缘。
    return .9*MapProposal(d)+.1*cosPdf;
}
float3 SkySample(float3 n,inout uint rng)
{
    bool chooseMap=HasMapProposal();
    if(chooseMap){float choose=Next(rng);chooseMap=choose<.9;}
    float3 direction=n;
    if(chooseMap)
    {
        uint node=1,leaves=(uint)(_EnvWidth*_EnvHeight);
        [loop] while(node<leaves)
        {
            float left=_EnvTree[2*node],right=_EnvTree[2*node+1];
            float u=Next(rng);
            // 选择一个有质量的子区。亮度范围很大时也不会取到质量为零的分支。
            node=2*node+((right>0 && (left==0 || u*(left+right)>=left))?1u:0u);
        }
        uint i=node-leaves,row=i/(uint)_EnvWidth,col=i-row*(uint)_EnvWidth;
        float2 u=Next2(rng);
        float phi=2*PI*((col+u.x)/_EnvWidth-.5)-radians(_EnvYaw);
        float y0=-cos(PI*row/_EnvHeight),y1=-cos(PI*(row+1)/_EnvHeight);
        float y=lerp(y0,y1,u.y),r=sqrt(saturate(1-y*y));
        direction=float3(sin(phi)*r,y,cos(phi)*r);
    }
    else
    {
        float2 u=Next2(rng);
        direction=CosineHemisphere(u,n);
    }
    return direction;
}
