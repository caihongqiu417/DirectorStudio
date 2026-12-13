#include "SkillPath.h"
#include <cstdio>

// Test the UE adapter's actual project-to-C mapping and the native DLL.
// No Unreal headers, objects or editor process participate in this check.
int main()
{
    const char* paths[]={"line","arc","home","return","orbit"};
    for(int i=0;i<5;++i){
        if(SkillStudioPath(paths[i],"")!=i||SkillStudioPath(paths[i],"flight")!=i)return 1;
    }
    if(SkillStudioPath("line","unknown")!=-1||sk_abi()!=1)return 2;
    const SkEntity actors[]={
        {1,0,0,0,{0,0,0},{},.4,1.7}, {7,1,0,0,{0,0,2},{},.4,1.7},
        {9,1,0,0,{0,0,-2},{},.4,1.7}, {11,0,0,0,{0,0,1},{},.4,1.7},
        {13,1,1,0,{1,0,1},{},.4,1.7}
    };
    static SkFrame out;
    const char* patterns[]={"sweep","field","field"};
    for(int i=0;i<3;++i){
        const int path=SkillStudioPath("line",patterns[i]);
        if(path!=(i==0?SK_SWEEP:SK_FIELD))return 3;
        const int targets=i==1?2:1,contacts=i==2?1:targets+1;
        SkCast cast{SK_SELF,SK_NEAREST,path,i==2?SK_HASTE:SK_FREEZE,2,2,
            .5,.25,10,0,0,5,.1,2.6,1,.5,{0,1,0},{0,0,4}};
        for(int f=0;f<=48;++f){
            if(sk_sample(&cast,actors,5,f/24.,&out)!=SK_OK)return 4;
            const int pulses=f<12?0:f<18?1:2;
            if(out.shot_count||out.contact_count!=pulses*contacts||
               out.status_count!=(pulses&&f<42?targets:0))return 5;
            for(int n=0;n<out.status_count;++n){
                const auto& s=out.statuses[n];
                if(s.target!=(i==2?1:n==0?7:9)||s.effect!=cast.effect||
                   s.stacks!=pulses||s.active!=(pulses==2))return 6;
            }
        }
    }
    std::puts("UE adapter path mapping and C ABI: 3 cases x 49 frames passed");
}
