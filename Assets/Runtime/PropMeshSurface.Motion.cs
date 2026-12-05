using UnityEngine;

internal sealed partial class PropMeshSurface
{
    // 时间以本作品帧间隔为 1。端点来自两次实际蒙皮，三角形的三个顶点可各自移动。
    internal readonly struct MovingTriangle
    {
        internal readonly Vector3 a,b,c,va,vb,vc;
        internal MovingTriangle(int i,int j,int k,Vector3[] before,Vector3[] after){
            a=before[i];b=before[j];c=before[k];
            va=after[i]-a;vb=after[j]-b;vc=after[k]-c;
        }
        MovingTriangle(Vector3 a,Vector3 b,Vector3 c,Vector3 va,Vector3 vb,Vector3 vc){
            this.a=a;this.b=b;this.c=c;this.va=va;this.vb=vb;this.vc=vc;
        }
        internal MovingTriangle Slice(float start,float end)=>new MovingTriangle(a+va*start,b+vb*start,c+vc*start,va*(end-start),vb*(end-start),vc*(end-start));
        internal void Bounds(out Vector3 low,out Vector3 high){
            var p=a+va;var q=b+vb;var r=c+vc;
            low=Vector3.Min(Vector3.Min(a,Vector3.Min(b,c)),Vector3.Min(p,Vector3.Min(q,r)));
            high=Vector3.Max(Vector3.Max(a,Vector3.Max(b,c)),Vector3.Max(p,Vector3.Max(q,r)));
        }
        internal float MaxSpeed(Vector3 axis)=>Mathf.Max(Vector3.Dot(va,axis),Mathf.Max(Vector3.Dot(vb,axis),Vector3.Dot(vc,axis)));
    }
    // 0.1 mm 是表面数值容差，世界单位为米，与技能半径无关。
    internal const float TouchTolerance=.0001f;
    static readonly Vector3 touchPad=Vector3.one*TouchTolerance;

    internal bool QueryBounds(Vector3 low,Vector3 high)=>nodes.Count>0 &&
        low.x<=nodes[0].high.x+TouchTolerance && high.x>=nodes[0].low.x-TouchTolerance &&
        low.y<=nodes[0].high.y+TouchTolerance && high.y>=nodes[0].low.y-TouchTolerance &&
        low.z<=nodes[0].high.z+TouchTolerance && high.z>=nodes[0].low.z-TouchTolerance;

    internal void SweepTriangle(MovingTriangle target,int[] corners,Vector3[] old,Vector3[] current,
        ref float first,ref Vector3 contact,ref Vector3 normal)
    {
        target.Bounds(out var low,out var high);low-=touchPad;high+=touchPad;
        if(!QueryBounds(low,high))return;
        float best=first;Vector3 point=contact,n=normal;
        void Visit(int id){
            var node=nodes[id];
            if(low.x>node.high.x||high.x<node.low.x||low.y>node.high.y||high.y<node.low.y||low.z>node.high.z||high.z<node.low.z)return;
            if(node.left!=0){Visit(node.left);if(best>0)Visit(node.right);return;}
            for(int j=node.begin;j<node.end;j++){
                ref var f=ref triangles[j];if(!f.Overlaps(low,high))continue;
                int i=f.first;
                var hand=new MovingTriangle(corners[i],corners[i+1],corners[i+2],old,current);
                if(FirstTouch(hand,target,best,out float t,out var pt,out var direction)){
                    best=t;point=pt;n=direction;if(best==0)return;
                }
            }
        }
        Visit(0);first=best;contact=point;normal=n;
    }

    // 在当前最近的两个点间放一条分离轴。用双方各顶点在这条轴上最快的相向速度，
    // 算出仍肯定隔开的时间；越过的只能是空档，下一次再量两张已变形的三角面。
    static bool FirstTouch(MovingTriangle hand,MovingTriangle body,float limit,out float t,out Vector3 point,out Vector3 normal)
    {
        t=0;point=normal=Vector3.zero;
        // 面法向能直接排除同处一个包围盒、整段始终在皮肤外侧的大多数邻面。
        // 两端在同一个轴上均保持同向分离，则线性移动的各对顶点中途也不会越过。
        float end=Mathf.Min(1,limit);
        if(PlaneSeparates(hand,body,end)||PlaneSeparates(body,hand,end))return false;
        for(int n=0;n<64 && t<limit && t<=1;n++){
            var s=new Face(hand.a+t*hand.va,hand.b+t*hand.vb,hand.c+t*hand.vc,0);
            var d=new Face(body.a+t*body.va,body.b+t*body.vb,body.c+t*body.vc,0);
            TriangleClosest(s,d,out var p,out var q);
            var gap=q-p;float length=gap.magnitude;
            if(length<=TouchTolerance){
                point=(p+q)*.5f;
                if(length>1e-7f)normal=-gap/length;
                else if(normal==Vector3.zero)normal=Vector3.Cross(d.ab,d.ac).normalized;
                return true;
            }
            var axis=gap/length;normal=-axis;
            float closing=hand.MaxSpeed(axis)+body.MaxSpeed(-axis);
            if(closing<=0)return false;
            // 只扣一半容差，让浮点更新在近平行的擦碰处仍能向前。
            float next=t+(length-TouchTolerance*.5f)/closing;
            if(next<=t)return false;
            t=next;
        }
        return false;
    }
    static bool PlaneSeparates(MovingTriangle plane,MovingTriangle other,float end){
        var n=Vector3.Cross(plane.b-plane.a,plane.c-plane.a);
        float pad=TouchTolerance*n.magnitude;
        float u=Vector3.Dot(n,other.a-plane.a),v=Vector3.Dot(n,other.b-plane.a),w=Vector3.Dot(n,other.c-plane.a);
        if(u< -pad && v< -pad && w< -pad){n=-n;u=-u;v=-v;w=-w;}
        else if(u<=pad||v<=pad||w<=pad)return false;
        float advance=plane.MaxSpeed(n)*end+pad;
        return u+Vector3.Dot(n,other.va)*end>advance && v+Vector3.Dot(n,other.vb)*end>advance &&
               w+Vector3.Dot(n,other.vc)*end>advance;
    }
    static bool EdgeCuts(Face other,Vector3 a,Vector3 b,out Vector3 point){
        var edge=b-a;float t=other.Hit(a,edge);point=t<=1?a+t*edge:a;return t<=1;
    }
    // 分离的凸三角形最近点来自点对面或边对边；已经穿过的边可在三角形内部相交。
    static void TriangleClosest(Face s,Face d,out Vector3 first,out Vector3 second)
    {
        var a=s.a;var b=a+s.ab;var c=a+s.ac;var p=d.a;var q=p+d.ab;var r=p+d.ac;
        if(EdgeCuts(d,a,b,out var cut)||EdgeCuts(d,b,c,out cut)||EdgeCuts(d,c,a,out cut)||
           EdgeCuts(s,p,q,out cut)||EdgeCuts(s,q,r,out cut)||EdgeCuts(s,r,p,out cut)){
            first=second=cut;return;
        }
        Vector3 x=a,y=ClosestOnFace(a,d);float best=(x-y).sqrMagnitude;
        void Pair(Vector3 u,Vector3 v){
            float distance=(u-v).sqrMagnitude;
            if(distance<best){best=distance;x=u;y=v;}
        }
        Pair(b,ClosestOnFace(b,d));Pair(c,ClosestOnFace(c,d));
        Pair(ClosestOnFace(p,s),p);Pair(ClosestOnFace(q,s),q);Pair(ClosestOnFace(r,s),r);
        void Edges(Vector3 u,Vector3 v,Vector3 w,Vector3 z){
            var e=v-u;var f=z-w;var diff=u-w;
            float ee=e.sqrMagnitude,ff=f.sqrMagnitude,ef=Vector3.Dot(e,f),ew=Vector3.Dot(e,diff),fw=Vector3.Dot(f,diff);
            // 边上端点的候选已在上面求过，这里只需两条直线最近点同处两条边的内部。
            double denom=(double)ee*ff-(double)ef*ef;if(denom<=0)return;
            double at=((double)ef*fw-(double)ff*ew)/denom;
            double bt=((double)ee*fw-(double)ef*ew)/denom;
            if(at>0 && at<1 && bt>0 && bt<1)Pair(u+(float)at*e,w+(float)bt*f);
        }
        Edges(a,b,p,q);Edges(a,b,q,r);Edges(a,b,r,p);Edges(b,c,p,q);Edges(b,c,q,r);Edges(b,c,r,p);
        Edges(c,a,p,q);Edges(c,a,q,r);Edges(c,a,r,p);
        first=x;second=y;
    }
}
