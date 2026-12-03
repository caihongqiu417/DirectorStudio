#include "../../../Assets/Resources/Sets/SeaWaves.cginc"
RWStructuredBuffer<float2> output;
[numthreads(9,1,1)]
void Check(uint3 id:SV_DispatchThreadID){
    const float xs[9]={-75,-57,-56,-55,0,55,56,57,75};
    float x=xs[id.x],phase=.5,t=3;
    float z=5.45+sin(x*.28+phase)+.55*sin(x*.73-phase)-.84+.21*sin(t*.45+x*.64)+.05*.74;
    float2 p=float2(x,z),broad=float2(.2,.1),small=float2(.04,.05);
    float foam=SeaFoam(p,t,phase,57,1,broad,small);
    float unbounded=SeaFoam(p,t,phase,1000,1,broad,small);
    output[id.x]=float2(foam,foam/unbounded);
}
