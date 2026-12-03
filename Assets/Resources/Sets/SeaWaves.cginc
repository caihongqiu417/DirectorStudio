// 海湾坐标以米计。两次采样使用同一张周期坡度贴图，第二层转向，避免沿第一层重复。
void SeaWaveUV(float2 p,float t,out float2 broad,out float2 small)
{
    broad=p/13+float2(t*.006,t*.002);
    small=float2(p.x*.73+p.y*.68,p.y*.73-p.x*.68)/3.7+float2(-t*.013,t*.008);
}

float3 SeaWaveNormal(float2 p,float t,float wind,float fine,float2 broad,float2 small,out float crest)
{
    float a=sin(dot(p,float2(.7,1.7))+t*.81+sin(p.x*.43)*.65);
    float b=sin(dot(p,float2(2.8,-1.3))-t*.95+sin(p.y*.82));
    float c=sin(p.x*5+p.y*8+t*2+sin(p.x*2.4+t));
    float3 n=normalize(float3((a*.047+b*.038+c*.019*fine)*(1+wind),1,(b*.063-c*.027*fine)*(1+wind)));
    crest=saturate(b*.5+c*.5);
    float2 slope=broad*.85+small*(fine*.49)+n.xz*.36;
    return normalize(float3(slope.x,1,slope.y));
}

float SeaFoam(float2 p,float t,float coastPhase,float coastHalfWidth,float fine,float2 broad,float2 small)
{
    // 沙岸网格的最后 2 米逐渐退出；更外侧虽仍有水面，却没有沙岸形成破浪。
    float shoreMask=1-smoothstep(coastHalfWidth-2,coastHalfWidth,abs(p.x));
    float coast=5.45+sin(p.x*.28+coastPhase)+.55*sin(p.x*.73-coastPhase)-.84;
    float depth=p.y-coast;
    float breaker=exp(-abs(depth-.21*sin(t*.45+p.x*.64)-small.y*.74)*3.9);
    float lace=smoothstep(.25,.68,.48+broad.x*2+small.y*2);
    return saturate(breaker*lace*.77+exp(-abs(depth-1.05+sin(t*.43+p.x*.7)*.2)*4)*lace*.17)*fine*shoreMask;
}
