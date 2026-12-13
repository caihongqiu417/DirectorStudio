#include "skill.h"
#include <math.h>
#include <stdio.h>
int main(void) {
    const SkCast cast = {
        SK_ENEMY, SK_NEAREST, SK_LINE, SK_FREEZE, 2, 2,
        0.5, 0.25, 10, 0, 0, 10, 0.1, 0, 1, 0.5, {0,1,0}, {5,0,0}
    };
    const SkEntity actors[] = {
        {1,0,0,0,{0,0,0},{0,0,0},0.4,1.8},
        {7,1,0,0,{5,0,0},{0,0,0},0.4,1.8}
    };
    static SkFrame frame;
    if(sk_abi()!=SK_ABI)return 1;
    int saw_flight=0, saw_mark=0, saw_freeze=0;
    for(int f=0;f<=90;f++){
        if(sk_sample(&cast,actors,2,f/30.0,&frame)!=SK_OK)return 2;
        if(frame.shot_count && !frame.shots[0].ended)saw_flight=1;
        if(frame.status_count){
            if(frame.statuses[0].active)saw_freeze=1;
            else saw_mark=1;
        }
    }
    if(!saw_flight||!saw_mark||!saw_freeze||frame.status_count||frame.contact_count!=2)return 3;
    if(frame.contacts[0].target!=7||fabs(frame.contacts[0].time-.95)>.00001)return 4;
    printf("Two hits, first at %.6f s, expired at frame 90.\n",frame.contacts[0].time);
    return 0;
}
