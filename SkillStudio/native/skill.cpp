#include "skill.h"
#if defined(_MSC_VER)
#include <cmath>
#endif

// Keep the browser adapter's byte offsets independent of engine vector types.
static_assert(sizeof(int)==4 && sizeof(SkCast)==152 && sizeof(SkEntity)==80);
static_assert(sizeof(SkShot)==2976 && sizeof(SkContact)==48 && sizeof(SkStatus)==32 && sizeof(SkMotion)==56);
static_assert(sizeof(SkFrame)==16+32*2976+2080*48+64*32);

namespace {
using V = SkPoint;
constexpr double hz=120, eps=1e-10;
double min(double a,double b){return a<b?a:b;}
double max(double a,double b){return a>b?a:b;}
double root(double x) {
#if defined(_MSC_VER)
    return std::sqrt(x);
#else
    return __builtin_sqrt(x);
#endif
}
V operator+(V a,V b){return {a.x+b.x,a.y+b.y,a.z+b.z};}
V operator-(V a,V b){return {a.x-b.x,a.y-b.y,a.z-b.z};}
V operator*(V a,double k){return {a.x*k,a.y*k,a.z*k};}
V mix(V a,V b,double f){return a+(b-a)*f;}
double dot(V a,V b){return a.x*b.x+a.y*b.y+a.z*b.z;}
double length(V a){return root(dot(a,a));}
double horizontal2(V a){return a.x*a.x+a.z*a.z;}
bool bounded(double x,double lo,double hi){return x>=lo && x<=hi;}
bool valid(V p){return bounded(p.x,-1e6,1e6)&&bounded(p.y,-1e6,1e6)&&bounded(p.z,-1e6,1e6);}
bool valid(const SkCast& c){
    return bounded(c.target,SK_ENEMY,SK_GROUND)&&bounded(c.order,SK_NEAREST,SK_CLUSTER)
        && bounded(c.path,SK_LINE,SK_FIELD)&&bounded(c.effect,SK_FREEZE,SK_NONE)
        && bounded(c.count,1,SK_SHOTS)&&bounded(c.stacks,1,10000)
        && bounded(c.release,0,3600)&&bounded(c.interval,0,3600)&&bounded(c.range,0,10000)
        && bounded(c.bend,-10000,10000)&&bounded(c.lift,-10000,10000)
        && bounded(c.speed,.01,10000)&&bounded(c.radius,0,10000)&&bounded(c.area,0,10000)
        && bounded(c.duration,0,86400)&&bounded(c.trail,0,2)&&valid(c.origin)&&valid(c.aim);
}

bool accepts(const SkCast& c,const SkEntity* e,int i) {
    if(c.target==SK_SELF)return i==0;
    return i!=0 && (e[i].team==e[0].team)==(c.target==SK_ALLY);
}

// Rank once at first release. Later shots cycle through this stable order even
// if entities change places. Ties cannot depend on the host's iteration order.
int select(const SkCast& c,const SkEntity* e,int n,int* order) {
    if(c.target==SK_GROUND||c.target==SK_SELF)return 0;
    int count=0;
    double distance[SK_ENTITIES];
    int neighbours[SK_ENTITIES];
    for(int i=1;i<n;i++){
        if(!accepts(c,e,i))continue;
        double d=horizontal2(e[i].pos-e[0].pos);
        if(d>c.range*c.range)continue;
        distance[i]=c.order==SK_FARTHEST?-d:d;
        neighbours[i]=0;
        if(c.order==SK_CLUSTER){
            for(int j=1;j<n;j++){
                if(j==i||!accepts(c,e,j))continue;
                double r=c.area+e[j].radius;
                if(horizontal2(e[j].pos-e[i].pos)<=r*r)neighbours[i]++;
            }
        }
        int at=count++;
        while(at){
            int prev=order[at-1];
            if(neighbours[prev]>neighbours[i] || (neighbours[prev]==neighbours[i] &&
               (distance[prev]<distance[i] || (distance[prev]==distance[i]&&e[prev].id<e[i].id))))break;
            order[at]=prev;
            at--;
        }
        order[at]=i;
    }
    return count;
}

// Solve |p + u*d|^2 = r^2 for the first encounter. The alternate form of
// the smaller root avoids subtracting almost equal values near the surface.
double entry(V p,V d,double r){
    double c=dot(p,p)-r*r;
    if(c<=0)return 0;
    double b=-dot(p,d);
    if(b<=0)return 2;
    double disc=b*b-dot(d,d)*c;
    return disc<0?2:c/(b+root(disc));
}

// Sweep a projectile sphere against a moving vertical capsule in the
// character's frame. Returns a fraction of the segment, or >1 for a miss.
double sweep(V p,V d,const SkEntity& e,double radius){
    double low=min(e.radius,e.height*.5),high=e.height-low,r=e.radius+radius;
    double side=entry({p.x,0,p.z},{d.x,0,d.z},r);
    if(side>1)return 2;
    if(bounded(p.y+d.y*side,low,high))return side;
    return min(entry(p-V{0,low,0},d,r),entry(p-V{0,high,0},d,r));
}

// Piecewise cubic approximation of a circle. No trigonometric host imports.
V turn(double cycles) {
    double q=4*(cycles-int(cycles));
    int quadrant=int(q);
    double t=q-quadrant,u=1-t;
    constexpr double k=.5522847498307936;
    double a=u*u*u+3*u*t*(u+k*t),b=t*t*t+3*t*u*(t+k*u);
    switch(quadrant&3) {
        case 0:return {a,b,0};
        case 1:return {-b,a,0};
        case 2:return {-a,-b,0};
        default:return {b,-a,0};
    }
}

// Integrate only the affected portions of an actor's path. A mark below the
// threshold leaves movement untouched. Reapplying an active mark extends it.
struct Track {
    double adjusted,begin,end,mark;
    int layers;
    double travel(double t,double factor)const{
        return t+adjusted+(factor-1)*max(0,min(t,end)-begin);
    }
    void apply(const SkCast& c,double t,double factor){
        if(end<=t+eps){
            adjusted+=(factor-1)*max(0,end-begin);
            layers=0;
            mark=t;
        }
        if(layers<c.stacks){
            ++layers;
            begin=t;
        }
        end=t+c.duration;
        if(layers<c.stacks)begin=end;
    }
};

bool later(const SkContact& a,const SkContact& b) {
    if(a.time!=b.time)return a.time>b.time;
    if(a.shot!=b.shot)return a.shot>b.shot;
    return a.target>b.target;
}

struct Scene {
    const SkCast& c;
    const SkEntity* e;
    int n;
    SkFrame& frame;
    Track* tracks;
    double factor;
    const V* origins;
    int originCount;

    V feet(int i,double t)const{
        return e[i].pos+e[i].velocity*tracks[i].travel(t,factor);
    }
    V center(int i,double t)const{return feet(i,t)+V{0,e[i].height*.55,0};}

    // Sort all arrivals within a tick before applying control. Actors use the
    // same path for every projectile in this tick, independent of shot order.
    void resolve(int first){
        for(int i=first+1;i<frame.contact_count;i++){
            SkContact a=frame.contacts[i];
            int j=i;
            while(j>first&&later(frame.contacts[j-1],a)){
                frame.contacts[j]=frame.contacts[j-1];
                j--;
            }
            frame.contacts[j]=a;
        }
        if(c.effect==SK_NONE || c.duration<=0)return;
        for(int j=first;j<frame.contact_count;j++){
            const auto& a=frame.contacts[j];
            if(a.target<0||a.immune)continue;
            for(int i=0;i<n;i++)if(e[i].id==a.target){
                tracks[i].apply(c,a.time-c.release,factor);
                break;
            }
        }
    }
};

struct FlightState {
    V start,goal,side,p;
    double leg,elapsed;
    unsigned long long touched;
    bool started,ended,present;
};
struct Flight : Scene {
    int id,target;
    double delay,age;
    FlightState& state;

    bool hit(int i)const{return (state.touched&(1ull<<i))!=0;}
    void contact(int i,V pos,double t,bool secondary=false) {
        auto& a=frame.contacts[frame.contact_count++];
        if(i>=0)state.touched|=1ull<<i;
        a={id,i<0?-1:e[i].id,i<0?0:e[i].immune,secondary?1:0,pos,c.release+delay+t};
    }
    // Area pulses are sampled directly at their authored times. Aim fixes
    // the sector direction at release, independent of hand/prop movement.
    void pulse(){
        const V point=c.path==SK_FIELD&&c.target==SK_GROUND?c.aim:feet(0,delay);
        if(c.effect==SK_HASTE){contact(0,center(0,delay),0);return;}
        V forward=c.aim-e[0].pos;
        forward.y=0;
        if(horizontal2(forward)<eps)forward={0,0,1};
        const double magnitude=length(forward);
        const double cosine=.17364817766693041; // cos(80 degrees)
        bool touched=false;
        for(int i=1;i<n;i++){
            if(e[i].team==e[0].team)continue;
            const V delta=feet(i,delay)-point;
            const double radius=c.area+e[i].radius;
            if(horizontal2(delta)>radius*radius||!bounded(delta.y,-e[i].height,e[0].height))continue;
            if(c.path==SK_SWEEP&&dot(delta,forward)<cosine*magnitude*root(horizontal2(delta)))continue;
            contact(i,center(i,delay),0,touched);
            touched=true;
        }
        if(!touched)contact(-1,point,0);
    }
    void impact(int i,V pos,double t) {
        contact(i,pos,t);
        if(c.area<=0||c.target==SK_SELF)return;
        for(int j=1;j<n;j++) {
            if(hit(j)||!accepts(c,e,j))continue;
            V p=feet(j,delay+t);
            double r=c.area+e[j].radius;
            if(horizontal2(p-pos)<=r*r && bounded(pos.y,p.y-c.area,p.y+e[j].height+c.area))
                contact(j,center(j,delay+t),t,true);
        }
    }

    // Resolve candidates chronologically so that a secondary burst in this
    // segment cannot overwrite a previous contact with the same entity.
    double segment(V a,V b,double t,double dt,double limit){
        if(c.target==SK_GROUND||c.target==SK_SELF)return 2;
        struct Hit {int index; double u;};
        Hit list[SK_ENTITIES];
        int count=0;
        for(int i=1;i<n;i++){
            if(hit(i)||!accepts(c,e,i))continue;
            V p=a-feet(i,delay+t),q=b-feet(i,delay+t+dt);
            double u=sweep(p,q-p,e[i],c.radius);
            if(u>limit+eps)continue;
            int j=count++;
            while(j>0 && (list[j-1].u>u || (list[j-1].u==u&&e[list[j-1].index].id>e[i].id))){
                list[j]=list[j-1];
                j--;
            }
            list[j]={i,u};
        }
        for(int j=0;j<count;j++){
            auto h=list[j];
            if(hit(h.index))continue;
            impact(h.index,mix(a,b,h.u),t+dt*h.u);
            if(c.path!=SK_RETURN)return h.u;
        }
        return 2;
    }

    V path(V from,V to,V side,double u,bool back)const{
        V p=mix(from,to,u);
        if(c.path==SK_LINE||c.path==SK_HOME)return p;
        double envelope=4*u*(1-u);
        V offset=side*(back?-c.bend:c.bend)+V{0,c.lift,0};
        if(c.path==SK_ORBIT){
            V spin=turn(2*u+double(id)/c.count);
            offset=side*(spin.x*c.bend)+V{0,spin.y*c.lift,0};
        }
        return p+offset*envelope;
    }

    V orbitSelf(V start,double t)const{
        double r=max(.05,max(e[0].radius+c.radius,max(c.bend,-c.bend)));
        double phase=double(id)/c.count+t*c.speed/(6.283185307179586*r);
        V spin=turn(phase);
        V pivot=center(0,delay+t);
        V ring=pivot+V{spin.x*r,(pivot.y-feet(0,delay+t).y)*.2+c.lift*.25*spin.x,spin.y*r};
        return mix(start,ring,min(1,t/.18));
    }

    int advance(int tick){
        bool orbit=c.target==SK_SELF && c.path==SK_ORBIT && c.duration>0;
        bool homing=c.path==SK_HOME && target>=0;
        bool returns=c.path==SK_RETURN;
        auto& shot=frame.shots[id];
        auto& f=state;
        if(!f.started){
            f.started=true;
            f.start=id<originCount?origins[id]:c.origin+(feet(0,delay)-e[0].pos);
            if(c.target==SK_SELF){
                impact(0,center(0,delay),0);
                if(!orbit){
                    f.ended=true;
                    return SK_OK;
                }
            }
            f.goal=target>=0?center(target,delay):c.aim;
            V offset=f.goal-feet(0,delay);
            double planar=root(horizontal2(offset));
            if(planar>c.range){
                double scale=c.range/planar;
                f.goal=feet(0,delay)+V{offset.x*scale,offset.y,offset.z*scale};
            }
            V delta=f.goal-f.start;
            double flat=root(horizontal2(delta));
            f.side=flat>eps?V{delta.z/flat,0,-delta.x/flat}:V{1,0,0};
            f.leg=orbit?c.duration:max(1e-6,(homing?max(c.range,length(delta)):length(delta))/c.speed);
            if(f.leg*(returns?2:1)>120)return SK_BAD_INPUT;
            f.p=f.start;
            f.present=true;
            shot.id=id;
            shot.target=orbit?e[0].id:(target>=0?e[target].id:-1);
            shot.trail_count=0;
        }
        double total=f.leg*(returns?2:1),limit=min(tick/hz-delay,total);
        double tailStart=max(0,age-c.trail);
        while(!f.ended && f.elapsed<limit){
            bool back=f.elapsed>=f.leg;
            double nextTime=back?limit:min(limit,f.leg);
            double dt=nextTime-f.elapsed;
            V next;
            if(orbit)next=orbitSelf(f.start,nextTime);
            else if(homing){
                V towards=center(target,delay+nextTime)-f.p;
                double d=length(towards);
                next=f.p+towards*(d<=dt*c.speed?1:dt*c.speed/d);
            }else if(back){
                V hand=f.start+(feet(0,delay+total)-feet(0,delay));
                next=path(f.goal,hand,f.side,(nextTime-f.leg)/f.leg,true);
            }else next=path(f.start,f.goal,f.side,nextTime/f.leg,false);
            double visible=min(1,max(0,(age-f.elapsed)/dt));
            double h=segment(f.p,next,f.elapsed,dt,visible);
            double u=min(h,visible),t=u==1?nextTime:f.elapsed+dt*u;
            f.ended=h<=1||t>=total-eps;
            if(c.trail>0 && t>=tailStart && shot.trail_count<SK_TRAIL-1){
                if(!shot.trail_count)shot.trail[shot.trail_count++]=mix(f.p,next,max(0,(tailStart-f.elapsed)/dt));
                if(!f.ended && tick%2==0 && t>tailStart+eps && t<age-eps)
                    shot.trail[shot.trail_count++]=next;
            }
            if(c.trail==0)shot.trail[0]=f.p;
            f.p=mix(f.p,next,u);
            f.elapsed=t;
            if(!back && nextTime==f.leg && age+eps>=f.leg && c.target==SK_GROUND)
                impact(-1,f.goal,f.leg);
            if(t>=age-eps||f.ended){
                if(f.ended && t<=tailStart+eps){
                    f.present=false;
                    break;
                }
                if(c.trail==0){
                    shot.trail[1]=f.p;
                    shot.trail_count=2;
                }else if(shot.trail_count<SK_TRAIL && t>tailStart+eps)
                    shot.trail[shot.trail_count++]=f.p;
                shot.pos=f.p;
                shot.ended=f.ended?1:0;
                shot.progress=f.ended?1:min(1,t/total);
                break;
            }
        }
        return SK_OK;
    }
};

double movementFactor(int effect) {
    if(effect==SK_FREEZE||effect==SK_ROOT)return 0;
    if(effect==SK_SLOW)return .5;
    if(effect==SK_HASTE)return 1.5;
    return 1;
}
}

extern "C" int sk_abi(void){return SK_ABI;}
extern "C" int sk_sample(const SkCast* c,const SkEntity* e,int n,double time,SkFrame* out){
    return sk_sample_motion(c,e,n,time,out,nullptr);
}

extern "C" int sk_sample_motion(const SkCast* c,const SkEntity* e,int n,double time,SkFrame* out,SkMotion* motion){
    return sk_sample_origins(c,e,n,time,out,motion,nullptr,0);
}
extern "C" int sk_sample_origins(const SkCast* c,const SkEntity* e,int n,double time,SkFrame* out,
                                 SkMotion* motion,const SkPoint* origins,int originCount){
    if(!out)return SK_BAD_INPUT;
    out->shot_count=out->contact_count=out->status_count=out->reserved=0;
    if(!c||!valid(*c)||!bounded(time,-1e9,1e9))return SK_BAD_INPUT;
    if(originCount<0||originCount>SK_SHOTS||(originCount&&!origins))return SK_BAD_INPUT;
    for(int i=0;i<originCount;i++)if(!valid(origins[i]))return SK_BAD_INPUT;
    if(!e||n<1||n>SK_ENTITIES)return SK_BAD_ENTITY;
    for(int i=0;i<n;i++){
        if(e[i].id<0||!valid(e[i].pos)||!valid(e[i].velocity)||
           !bounded(e[i].radius,0,10000)||!bounded(e[i].height,.001,10000))return SK_BAD_ENTITY;
        for(int j=0;j<i;j++)if(e[i].id==e[j].id)return SK_BAD_ENTITY;
    }
    int order[SK_ENTITIES];
    int count=select(*c,e,n,order);
    Track tracks[SK_ENTITIES]{};
    FlightState states[SK_SHOTS]{};
    double age=time-c->release;
    Scene scene{*c,e,n,*out,tracks,movementFactor(c->effect),origins,originCount};
    // Share an absolute 120 Hz grid across shots. Sweep the entire segment
    // before interpolating the requested fraction, including after a seek.
    if(c->path==SK_SWEEP||c->path==SK_FIELD){
        for(int i=0;i<c->count;i++){
            const double delay=i*c->interval;
            if(delay>age+eps)break;
            const int first=out->contact_count;
            Flight flight{scene,i,-1,delay,age-delay,states[i]};
            flight.pulse();
            scene.resolve(first);
        }
    }else for(int tick=1;(tick-1)/hz<=age+eps;tick++){
        int first=out->contact_count;
        bool live=false;
        for(int i=0;i<c->count;i++){
            auto& f=states[i];
            double delay=i*c->interval,local=max(0,age-delay);
            if(f.ended||delay>age+eps||(f.started&&f.elapsed>=local-eps))continue;
            live=true;
            if(delay>=tick/hz-eps)continue;
            Flight flight{scene,i,count?order[i%count]:-1,delay,local,f};
            int code=flight.advance(tick);
            if(code!=SK_OK)return code;
        }
        scene.resolve(first);
        if(!live)break;
    }
    for(int i=0;i<c->count;i++)if(states[i].present){
        int j=out->shot_count++;
        if(j!=i)out->shots[j]=out->shots[i];
    }
    for(int i=0;i<n;i++){
        auto& track=tracks[i];
        bool marked=track.layers>0 && track.end>age+eps;
        bool active=marked&&track.layers==c->stacks;
        if(marked)out->statuses[out->status_count++]={e[i].id,c->effect,track.layers,active?1:0,
            c->release+(active?track.begin:track.mark),c->release+track.end};
        if(motion){
            double distance=length(e[i].velocity)*max(0,c->release+track.travel(age,scene.factor));
            motion[i]={scene.feet(i,age),e[i].velocity*(active?scene.factor:1),distance};
        }
    }
    return SK_OK;
}

#if defined(__wasm__)
// Per-WebAssembly-instance exchange buffers. Native hosts supply their own.
extern "C" SkCast* sk_input(){static SkCast cast;return &cast;}
extern "C" SkEntity* sk_entities(){static SkEntity entities[SK_ENTITIES];return entities;}
extern "C" SkFrame* sk_output(){static SkFrame frame;return &frame;}
extern "C" SkMotion* sk_motion(){static SkMotion motion[SK_ENTITIES];return motion;}
extern "C" SkPoint* sk_origins(){static SkPoint origins[SK_SHOTS];return origins;}
#endif
