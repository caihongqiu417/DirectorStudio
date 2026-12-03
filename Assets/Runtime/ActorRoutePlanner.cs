using System;
using System.Collections.Generic;
using System.Threading;
using UnityEngine;

[Serializable]
public sealed class ActorRouteSettings
{
    public bool configured;
    public int originFrame,targetFrame;
    public Vector2 destination;
    // 米：胶囊半径、总高、台阶最大高度、搜索边距；坡度使用度。
    public float radius=.32f,height=1.72f,step=.18f,slope=35f,margin=6f;
    public List<string> blockers=new List<string>();
}

/* 使用道具实际本地包围盒及场上姿态。八个角投影的凸包保留旋转；凹口和桌底按实心包络处理。 */
internal sealed class RouteBlocker
{
    public Vector2[] hull;
    public float bottom,top;
    public bool level;
    public Rect area;

    public static RouteBlocker FromBox(Bounds bounds,Matrix4x4 matrix)
    {
        var points=new List<Vector2>(8);
        var box=new RouteBlocker{bottom=float.PositiveInfinity,top=float.NegativeInfinity};
        for(int i=0;i<8;i++){
            var sign=new Vector3((i&1)==0?-1:1,(i&2)==0?-1:1,(i&4)==0?-1:1);
            var v=matrix.MultiplyPoint3x4(bounds.center+Vector3.Scale(bounds.extents,sign));
            box.bottom=Math.Min(box.bottom,v.y);box.top=Math.Max(box.top,v.y);
            var point=new Vector2(v.x,v.z);if(!points.Contains(point))points.Add(point);
        }
        // 围出包含八角的最小凸多边形。倾斜箱子的上下平面投影并不相同。
        points.Sort((a,b)=>a.x==b.x?a.y.CompareTo(b.y):a.x.CompareTo(b.x));
        var chain=new List<Vector2>();
        void Add(Vector2 p,int first){while(chain.Count>=first+2&&Cross(chain[chain.Count-1]-chain[chain.Count-2],p-chain[chain.Count-1])<=0)chain.RemoveAt(chain.Count-1);chain.Add(p);}
        foreach(var p in points)Add(p,0);
        int split=chain.Count-1;for(int i=points.Count-2;i>=0;i--)Add(points[i],split);
        if(chain.Count>1)chain.RemoveAt(chain.Count-1);
        box.hull=chain.ToArray();box.level=Mathf.Abs(Vector3.Dot(matrix.MultiplyVector(Vector3.up).normalized,Vector3.up))>.999f;
        float z0=float.PositiveInfinity,z1=float.NegativeInfinity;foreach(var p in points){z0=Math.Min(z0,p.y);z1=Math.Max(z1,p.y);}
        box.area=Rect.MinMaxRect(points[0].x,z0,points[points.Count-1].x,z1);return box;
    }
    static float Cross(Vector2 u,Vector2 v)=>u.x*v.y-u.y*v.x;
    static float PointEdge(Vector2 p,Vector2 a,Vector2 b)
    {
        var edge=b-a;float t=edge.sqrMagnitude>0?Mathf.Clamp01(Vector2.Dot(p-a,edge)/edge.sqrMagnitude):0;
        return (p-(a+edge*t)).sqrMagnitude;
    }
    bool Inside(Vector2 p)
    {
        if(hull.Length<3)return false;
        for(int i=0;i<hull.Length;i++)if(Cross(hull[(i+1)%hull.Length]-hull[i],p-hull[i])<0)return false;
        return true;
    }
    public float Distance(Vector2 p)
    {
        if(Inside(p))return 0;
        float sq=float.PositiveInfinity;for(int i=0;i<hull.Length;i++)sq=Mathf.Min(sq,PointEdge(p,hull[i],hull[(i+1)%hull.Length]));
        return Mathf.Sqrt(sq);
    }
    public bool Touches(Vector2 a,Vector2 b,float radius)
    {
        if(Mathf.Max(a.x,b.x)<area.xMin-radius||Mathf.Min(a.x,b.x)>area.xMax+radius||
           Mathf.Max(a.y,b.y)<area.yMin-radius||Mathf.Min(a.y,b.y)>area.yMax+radius)return false;
        if(Inside(a)||Inside(b))return true;
        float sq=radius*radius;
        for(int i=0;i<hull.Length;i++){
            var c=hull[i];var d=hull[(i+1)%hull.Length];var u=b-a;var v=d-c;float den=Cross(u,v);
            if(Mathf.Abs(den)>1e-8f){
                float t=Cross(c-a,v)/den,s=Cross(c-a,u)/den;
                if(t>=0&&t<=1&&s>=0&&s<=1)return true;
            }
            if(Mathf.Min(Mathf.Min(PointEdge(a,c,d),PointEdge(b,c,d)),Mathf.Min(PointEdge(c,a,b),PointEdge(d,a,b)))<=sq)return true;
        }
        return false;
    }
}

/* 局部八邻接 A*。串点与简化共用同一个胶囊净空检查，回放直接读取输出的普通 MoveKey。 */
internal sealed class ActorRoutePlanner
{
    readonly ActorRouteSettings cfg;
    readonly StageTerrainGrid terrain;
    readonly List<RouteBlocker> blockers;
    public IReadOnlyList<RouteBlocker> Obstacles=>blockers;
    readonly CancellationToken cancel;
    readonly float cell,resolution,slopeRatio;
    public List<Vector3> world=new List<Vector3>();
    public List<Vector3> preview=new List<Vector3>();
    public List<MoveKey> keys=new List<MoveKey>();
    public float length;
    public int visited;

    public ActorRoutePlanner(ActorRouteSettings cfg,StageTerrainGrid terrain,List<RouteBlocker> blockers,CancellationToken cancel=default)
    {
        this.cfg=cfg;this.terrain=terrain;this.blockers=blockers;this.cancel=cancel;
        // 栅格只用于寻找转向点，窄门是否能通过由连续线段距包络的距离判定。
        cell=Mathf.Clamp(cfg.radius*.55f,.10f,.28f);
        resolution=Math.Min(cell*.5f,terrain==null?.12f:Math.Min(terrain.width,terrain.depth)/(StageTerrainGrid.Cells*3f));
        slopeRatio=Mathf.Tan(cfg.slope*Mathf.Deg2Rad);
    }
    bool Ground(Vector2 p,out float ground)
    {
        ground=0;if(terrain==null)return true;
        if(!terrain.Sample(p.x,p.y,out ground))return false;

        // 同渲染网格一样，以左下至右上的对角线选择脚下三角面。
        float x=(p.x-terrain.minX)*StageTerrainGrid.Cells/terrain.width,z=(p.y-terrain.minZ)*StageTerrainGrid.Cells/terrain.depth;
        int i=Math.Min(Mathf.FloorToInt(x),StageTerrainGrid.Cells-1),j=Math.Min(Mathf.FloorToInt(z),StageTerrainGrid.Cells-1);
        int a=j*StageTerrainGrid.Side+i,d=a+StageTerrainGrid.Side+1;
        int b=x-i>=z-j?a+1:a+StageTerrainGrid.Side;
        var normal=Vector3.Cross(terrain.vertices[b]-terrain.vertices[a],terrain.vertices[d]-terrain.vertices[a]);
        return normal.x*normal.x+normal.z*normal.z<=normal.y*normal.y*slopeRatio*slopeRatio+1e-10f;
    }
    bool Height(Vector2 p,out float ground,out float foot)
    {
        foot=0;if(!Ground(p,out ground))return false;foot=ground;
        if(terrain!=null){
            float r=cfg.radius;
            if(!Ground(p+new Vector2(r,0),out _)||!Ground(p-new Vector2(r,0),out _)||
               !Ground(p+new Vector2(0,r),out _)||!Ground(p-new Vector2(0,r),out _))return false;
        }
        // 水平低台阶从边缘外一个半径渐升至顶面；这会成为可回放的走位高度键。
        foreach(var b in blockers){
            if(!b.level||b.top<=ground||b.top>ground+cfg.step+.0001f)continue;
            if(!b.Touches(p,p,cfg.radius))continue;
            float weight=Mathf.Clamp01(1-b.Distance(p)/cfg.radius);
            foot=Mathf.Max(foot,Mathf.Lerp(ground,b.top,weight));
        }
        return true;
    }
    public bool Clear(Vector2 a,Vector2 b)
    {
        float distance=Vector2.Distance(a,b);int n=Math.Max(1,Mathf.CeilToInt(distance/resolution));
        if(!Height(a,out var ground,out var foot))return false;
        var prev=a;
        for(int i=1;i<=n;i++){
            if((i&63)==0)cancel.ThrowIfCancellationRequested();
            var p=Vector2.Lerp(a,b,i/(float)n);if(!Height(p,out var nextGround,out var nextFoot))return false;
            // 横向做连续线段/凸包净空，竖向按这一小段的支撑面与演员总高检查。
            foreach(var box in blockers){
                if(box.top<=Mathf.Min(foot,nextFoot)+.001f||box.bottom>=Mathf.Max(foot,nextFoot)+cfg.height)continue;
                if(box.level&&box.top<=Mathf.Min(ground,nextGround)+cfg.step+.0001f)continue;
                if(box.Touches(prev,p,cfg.radius))return false;
            }
            prev=p;ground=nextGround;foot=nextFoot;
        }
        return true;
    }
    struct QueueNode : IComparable<QueueNode> {
        public int index;public float total;
        public int CompareTo(QueueNode b){int n=total.CompareTo(b.total);return n==0?index.CompareTo(b.index):n;}
    }
    List<Vector2> Search(Vector2 start,Vector2 goal)
    {
        if(Clear(start,goal))return new List<Vector2>{start,goal};
        var lo=Vector2.Min(start,goal)-Vector2.one*cfg.margin;
        var hi=Vector2.Max(start,goal)+Vector2.one*cfg.margin;
        if(terrain!=null){
            lo=Vector2.Max(lo,new Vector2(terrain.minX,terrain.minZ));hi=Vector2.Min(hi,new Vector2(terrain.minX+terrain.width,terrain.minZ+terrain.depth));
        }
        int nx=Mathf.CeilToInt((hi.x-lo.x)/cell)+1,nz=Mathf.CeilToInt((hi.y-lo.y)/cell)+1;
        if((long)nx*nz>150000)throw new InvalidOperationException("搜索区域超过 15 万格。请缩短路线、减小搜索边距，或分段规划。");
        // 此上限限制一次预览的内存与工作量。扩大搜索边距会允许路线绕得更远。
        int count=nx*nz;var cost=new float[count];var parent=new int[count];var closed=new bool[count];var open=new SortedSet<QueueNode>();
        for(int i=0;i<count;i++)cost[i]=float.PositiveInfinity;
        int Col(float x)=>Mathf.RoundToInt((x-lo.x)/cell);
        int Row(float y)=>Mathf.RoundToInt((y-lo.y)/cell);
        Vector2 Point(int id)=>lo+new Vector2(id%nx*cell,id/nx*cell);
        int sx=Col(start.x),sz=Row(start.y);
        void Push(int id,int from,float c){
            if(c>=cost[id])return;var p=Point(id);float h=Vector2.Distance(p,goal);
            if(!float.IsPositiveInfinity(cost[id]))open.Remove(new QueueNode{index=id,total=cost[id]+h});
            cost[id]=c;parent[id]=from;open.Add(new QueueNode{index=id,total=c+h});
        }
        for(int j=sz-1;j<=sz+1;j++)for(int i=sx-1;i<=sx+1;i++){
            if(i<0||i>=nx||j<0||j>=nz)continue;int id=j*nx+i;var p=Point(id);
            if(Clear(start,p))Push(id,-1,Vector2.Distance(start,p));
        }
        while(open.Count>0){
            if((visited&31)==0)cancel.ThrowIfCancellationRequested();
            var next=open.Min;open.Remove(next);int id=next.index;closed[id]=true;visited++;
            int x=id%nx,z=id/nx;var p=Point(id);
            if((p-goal).sqrMagnitude<=4*cell*cell && Clear(p,goal)){
                var result=new List<Vector2>{goal};for(int k=id;k>=0;k=parent[k])result.Add(Point(k));
                result.Add(start);result.Reverse();return result;
            }
            for(int j=Math.Max(0,z-1);j<=Math.Min(nz-1,z+1);j++)for(int i=Math.Max(0,x-1);i<=Math.Min(nx-1,x+1);i++){
                int adj=j*nx+i;if(closed[adj])continue;var q=Point(adj);float c=cost[id]+Vector2.Distance(p,q);
                if(c<cost[adj]&&Clear(p,q))Push(adj,id,c);
            }
        }
        throw new InvalidOperationException("在当前搜索边距内没有可通行路线。请检查门宽、阻挡物、坡度或扩大搜索边距。");
    }
    public void Build(Vector3 from,Vector2 goal,int start,int end,bool followsTerrain)
    {
        var origin=new Vector2(from.x,from.z);if(end<=start)throw new InvalidOperationException("到达帧须晚于当前帧。");
        if(!Clear(origin,origin))throw new InvalidOperationException("起点没有胶囊净空，或超出可走地形。");
        if(!Clear(goal,goal))throw new InvalidOperationException("终点没有胶囊净空，或超出可走地形。");
        if(Vector2.Distance(origin,goal)<.02f)throw new InvalidOperationException("请将终点放到另一处地面。");
        Height(origin,out float g,out float baseFoot);float fromWorld=followsTerrain?from.y+g:from.y;
        if(Mathf.Abs(baseFoot-fromWorld)>.12f)throw new InvalidOperationException("当前脚点未落在可走地表。请先把起点放到地面，再规划。");
        // 删除能直达的中间栅格点；每个捷径都再次检查半径、净高和地面坡度。
        var path=Search(origin,goal);var corners=new List<Vector2>{origin};
        for(int i=0;i<path.Count-1;){
            int j=path.Count-1;while(j>i+1&&!Clear(path[i],path[j]))j--;corners.Add(path[j]);i=j;
        }
        var heights=new List<float>();var travelled=new List<float>();
        void Add(Vector2 p,float ground,float foot){world.Add(new Vector3(p.x,foot,p.y));heights.Add(followsTerrain?foot-ground:foot);travelled.Add(length);}
        Add(origin,g,baseFoot);preview.Add(world[0]);
        for(int i=1;i<corners.Count;i++){
            var a=corners[i-1];var b=corners[i];int n=Math.Max(1,Mathf.CeilToInt(Vector2.Distance(a,b)/resolution));
            var ys=new float[n+1];var floor=new float[n+1];var z=new float[n+1];
            for(int k=0;k<=n;k++){Height(Vector2.Lerp(a,b,k/(float)n),out floor[k],out ys[k]);z[k]=followsTerrain?ys[k]-floor[k]:ys[k];}
            // 直线仍需保留低台阶与山脊的高度拐点；厘米量级容差用于减少可编辑的键数量。
            var kept=new SortedSet<int>{n};var spans=new Stack<Vector2Int>();spans.Push(new Vector2Int(0,n));
            while(spans.Count>0){var span=spans.Pop();int l=span.x,r=span.y,peak=-1;float deviation=.018f;
                for(int k=l+1;k<r;k++){float error=Mathf.Abs(z[k]-Mathf.Lerp(z[l],z[r],(k-l)/(float)(r-l)));if(error>deviation){deviation=error;peak=k;}}
                if(peak>=0){kept.Add(peak);spans.Push(new Vector2Int(l,peak));spans.Push(new Vector2Int(peak,r));}}
            for(int k=1;k<=n;k++){var p=Vector2.Lerp(a,b,k/(float)n);var v=new Vector3(p.x,ys[k],p.y);
                length+=Vector3.Distance(preview[preview.Count-1],v);preview.Add(v);
                if(kept.Contains(k))Add(p,floor[k],ys[k]);}
        }
        // 按累计空间距离分配场次帧。每个转弯独占一帧，首尾严格落在用户给定区间。
        if(world.Count>end-start+1)throw new InvalidOperationException("帧数不足以容纳全部转弯和地面高差，请延后到达帧。");
        for(int i=0;i<world.Count;i++){
            int f=Mathf.RoundToInt(Mathf.Lerp(start,end,travelled[i]/length));
            if(i>0)f=Mathf.Clamp(f,keys[i-1].frame+1,end-world.Count+i+1);
            var v=world[i];var heading=i+1<world.Count?world[i+1]-v:v-world[i-1];
            keys.Add(new MoveKey{frame=f,position=new Vector3(v.x,heights[i],v.z),yaw=Mathf.Atan2(heading.x,heading.z)*Mathf.Rad2Deg});
        }
    }
}
