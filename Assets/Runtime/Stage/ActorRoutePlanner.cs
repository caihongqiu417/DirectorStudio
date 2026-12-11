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
    readonly SetDesigner.WalkPart[] importedGround;
    readonly List<RouteBlocker> blockers;
    public IReadOnlyList<RouteBlocker> Obstacles=>blockers;
    readonly CancellationToken cancel;
    readonly float cell,resolution,slopeRatio;
    public List<Vector3> world=new List<Vector3>();
    public List<Vector3> preview=new List<Vector3>();
    public List<MoveKey> keys=new List<MoveKey>();
    public float length;
    public int visited;

    public ActorRoutePlanner(ActorRouteSettings cfg,StageTerrainGrid terrain,List<RouteBlocker> blockers,CancellationToken cancel=default,
        SetDesigner.WalkPart[] importedGround=null)
    {
        this.cfg=cfg;this.terrain=terrain;this.blockers=blockers;this.cancel=cancel;
        this.importedGround=importedGround??Array.Empty<SetDesigner.WalkPart>();
        // 栅格只用于寻找转向点，窄门是否能通过由连续线段距包络的距离判定。
        cell=Mathf.Clamp(cfg.radius*.55f,.10f,.28f);
        resolution=Math.Min(cell*.5f,terrain==null?.12f:Math.Min(terrain.width,terrain.depth)/(StageTerrainGrid.Cells*3f));
        slopeRatio=Mathf.Tan(cfg.slope*Mathf.Deg2Rad);
    }
    internal float MotionGroundHeight(float x,float z,float radius)
    {
        float height=float.NegativeInfinity;
        if(terrain==null)height=0f;
        else if(terrain.Sample(x,z,out float floor))height=floor;
        void Sample(float dx,float dz)
        {
            float top=float.NegativeInfinity;var normal=Vector3.zero;
            foreach(var part in importedGround)part.Sample(x+dx,z+dz,ref top,ref normal);
            if(normal.y>.01f)top+=(normal.x*dx+normal.z*dz)/normal.y;
            height=Mathf.Max(height,top);
        }
        if(importedGround.Length!=0){Sample(0,0);Sample(-radius,0);Sample(radius,0);Sample(0,-radius);Sample(0,radius);}
        return float.IsNegativeInfinity(height)?0f:height;
    }
    bool Ground(Vector2 p,out float ground)
    {
        ground=0;
        var normal=Vector3.up;
        if(terrain!=null){
            if(terrain.Sample(p.x,p.y,out ground)){
                float x=(p.x-terrain.minX)*StageTerrainGrid.Cells/terrain.width,z=(p.y-terrain.minZ)*StageTerrainGrid.Cells/terrain.depth;
                int i=Math.Min(Mathf.FloorToInt(x),StageTerrainGrid.Cells-1),j=Math.Min(Mathf.FloorToInt(z),StageTerrainGrid.Cells-1);
                int a=j*StageTerrainGrid.Side+i,d=a+StageTerrainGrid.Side+1;
                int b=x-i>=z-j?a+1:a+StageTerrainGrid.Side;
                normal=Vector3.Cross(terrain.vertices[b]-terrain.vertices[a],terrain.vertices[d]-terrain.vertices[a]).normalized;
            }else ground=float.NegativeInfinity;
        }
        foreach(var part in importedGround)part.Sample(p.x,p.y,ref ground,ref normal);
        return !float.IsNegativeInfinity(ground) && normal.x*normal.x+normal.z*normal.z<=normal.y*normal.y*slopeRatio*slopeRatio+1e-10f;
    }
    bool Height(Vector2 p,out float ground,out float foot,float reserve=0f)
    {
        foot=0;if(!Ground(p,out ground))return false;foot=ground;
        if(terrain!=null || importedGround.Length>0){
            // 检查演员占地，而不是只凭脚点中心线穿过高坎的边缘。
            float r=cfg.radius+reserve;
            float limit=Mathf.Max(cfg.step,cfg.radius*slopeRatio),groundAtCenter=ground;
            for(int z=-1;z<=1;z++)for(int x=-1;x<=1;x++){
                if(x==0 && z==0)continue;
                if(importedGround.Length==0 && x!=0 && z!=0)continue;
                var direction=new Vector2(x,z).normalized;
                if(!Supports(p+direction*cfg.radius) || (reserve>0 && !Supports(p+direction*r)))return false;
            }
            bool Supports(Vector2 sample)
            {
                return Ground(sample,out float side) && (importedGround.Length==0 || Mathf.Abs(side-groundAtCenter)<=limit);
            }
            foreach(var part in importedGround)
                if(part.BlocksFootprint(p,r,ground+limit+.0001f,ground+cfg.height))return false;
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
    public bool Clear(Vector2 a,Vector2 b)=>Clear(a,b,0f);
    bool Clear(Vector2 a,Vector2 b,float reserve)
    {
        float distance=Vector2.Distance(a,b);int n=Math.Max(1,Mathf.CeilToInt(distance/resolution));
        if(!Height(a,out var ground,out var foot,reserve))return false;
        var prev=a;
        for(int i=1;i<=n;i++){
            if((i&63)==0)cancel.ThrowIfCancellationRequested();
            var p=Vector2.Lerp(a,b,i/(float)n);if(!Height(p,out var nextGround,out var nextFoot,reserve))return false;
            if(importedGround.Length>0 && Mathf.Abs(nextGround-ground)>
                Mathf.Max(cfg.step,Vector2.Distance(prev,p)*slopeRatio)+Mathf.Epsilon)return false;
            // 横向做连续线段/凸包净空，竖向按这一小段的支撑面与演员总高检查。
            foreach(var box in blockers){
                if(box.top<=Mathf.Min(foot,nextFoot)+.001f||box.bottom>=Mathf.Max(foot,nextFoot)+cfg.height)continue;
                if(box.level&&box.top<=Mathf.Min(ground,nextGround)+cfg.step+.0001f)continue;
                if(box.Touches(prev,p,cfg.radius+reserve))return false;
            }
            prev=p;ground=nextGround;foot=nextFoot;
        }
        return true;
    }
    struct QueueNode : IComparable<QueueNode> {
        public int index;public float total;
        public int CompareTo(QueueNode b){int n=total.CompareTo(b.total);return n==0?index.CompareTo(b.index):n;}
    }
    List<Vector2> Search(Vector2 start,Vector2 goal,float reserve)
    {
        if(Clear(start,goal,reserve))return new List<Vector2>{start,goal};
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
            if(Clear(start,p,reserve))Push(id,-1,Vector2.Distance(start,p));
        }
        while(open.Count>0){
            if((visited&31)==0)cancel.ThrowIfCancellationRequested();
            var next=open.Min;open.Remove(next);int id=next.index;closed[id]=true;visited++;
            int x=id%nx,z=id/nx;var p=Point(id);
            if((p-goal).sqrMagnitude<=4*cell*cell && Clear(p,goal,reserve)){
                var result=new List<Vector2>{goal};for(int k=id;k>=0;k=parent[k])result.Add(Point(k));
                result.Add(start);result.Reverse();return result;
            }
            for(int j=Math.Max(0,z-1);j<=Math.Min(nz-1,z+1);j++)for(int i=Math.Max(0,x-1);i<=Math.Min(nx-1,x+1);i++){
                int adj=j*nx+i;if(closed[adj])continue;var q=Point(adj);float c=cost[id]+Vector2.Distance(p,q);
                if(c<cost[adj]&&Clear(p,q,reserve))Push(adj,id,c);
            }
        }
        return null;
    }
    public void Build(Vector3 from,Vector2 goal,int start,int end,bool followsTerrain)
    {
        var origin=new Vector2(from.x,from.z);if(end<=start)throw new InvalidOperationException("到达帧须晚于当前帧。");
        if(!Clear(origin,origin))throw new InvalidOperationException("起点没有胶囊净空，或超出可走地形。");
        if(!Clear(goal,goal))throw new InvalidOperationException("终点没有胶囊净空，或超出可走地形。");
        if(Vector2.Distance(origin,goal)<.02f)throw new InvalidOperationException("请将终点放到另一处地面。");
        Height(origin,out float g,out float baseFoot);float fromWorld=followsTerrain?from.y+g:from.y;
        if(Mathf.Abs(baseFoot-fromWorld)>.12f)throw new InvalidOperationException("当前脚点未落在可走地表。请先把起点放到地面，再规划。");
        // 优先保留一个搜索网格的转向余量；窄门和紧贴布景的起终点仍可走真实胶囊能通过的路线。
        float reserve=cell;
        var path=Clear(origin,origin,reserve)&&Clear(goal,goal,reserve)?Search(origin,goal,reserve):null;
        if(path==null){reserve=0f;path=Search(origin,goal,reserve);}
        if(path==null)throw new InvalidOperationException("在当前搜索边距内没有可通行路线。请检查门宽、阻挡物、坡度或扩大搜索边距。");
        var corners=new List<Vector2>{origin};
        for(int i=0;i<path.Count-1;){
            int j=path.Count-1;while(j>i+1&&!Clear(path[i],path[j],reserve))j--;corners.Add(path[j]);i=j;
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

    /* 用导演手动 K 出的路径点直接求解：首尾严格落在起止帧，途中点是硬约束（走位路径依次经过）。
       keys 保留用户给定的高度约定（跟随地形时 y 为相对抬升），world/preview 用绝对脚点供取景与显示。 */
    public void BuildFromKeys(IReadOnlyList<MoveKey> manual,int start,int end,bool followsTerrain)
    {
        if(end<=start)throw new InvalidOperationException("到达帧须晚于当前帧。");
        if(manual==null||manual.Count<2)throw new InvalidOperationException("请先 K 出起点与终点关键帧。");
        keys=new List<MoveKey>(manual.Count);
        foreach(var k in manual)keys.Add(new MoveKey{frame=k.frame,position=k.position,yaw=k.yaw,ease=k.ease,smartWalk=k.smartWalk,smartEnd=k.smartEnd});
        keys.Sort((a,b)=>a.frame.CompareTo(b.frame));
        if(keys[0].frame!=start||keys[keys.Count-1].frame!=end)
            throw new InvalidOperationException("智能行走的首末关键帧须落在起止帧。");
        for(int i=1;i<keys.Count;i++)if(keys[i].frame<=keys[i-1].frame)
            throw new InvalidOperationException("关键帧须按时间递增且互不相同。");
        // 朝向按路径方向重算（像 A* 绕障那样面向前进方向）：手动 K 的路点沿用原朝向，
        // 不重算的话角色会保持原朝向平移、根本不转身。
        for(int i=0;i<keys.Count;i++){
            var at=keys[i].position;
            var heading=i+1<keys.Count?keys[i+1].position-at:at-keys[i-1].position;
            if(heading.sqrMagnitude>1e-8f)keys[i].yaw=Mathf.Atan2(heading.x,heading.z)*Mathf.Rad2Deg;
        }
        var origin=new Vector2(keys[0].position.x,keys[0].position.z);
        if(!Clear(origin,origin))throw new InvalidOperationException("起点没有胶囊净空，或超出可走地形。");
        for(int i=0;i<keys.Count;i++){
            var p=new Vector2(keys[i].position.x,keys[i].position.z);
            if(!Clear(p,p))throw new InvalidOperationException("第 "+keys[i].frame+" 帧路点没有胶囊净空，或超出可走地形。");
            if(i>0){
                var a=new Vector2(keys[i-1].position.x,keys[i-1].position.z);
                if(!Clear(a,p))throw new InvalidOperationException("第 "+keys[i-1].frame+" 帧到第 "+keys[i].frame+" 帧之间没有可通行路线。");
            }
        }
        world=new List<Vector3>(keys.Count);
        foreach(var k in keys){
            var p=new Vector2(k.position.x,k.position.z);
            Height(p,out float ground,out float foot);
            world.Add(new Vector3(p.x,followsTerrain?foot:k.position.y,p.y));
        }
        preview=new List<Vector3>();length=0f;
        for(int i=0;i<world.Count;i++){
            var v=world[i];
            if(i==0){preview.Add(v);continue;}
            var a=world[i-1];
            int n=Mathf.Max(1,Mathf.CeilToInt(Vector2.Distance(new Vector2(a.x,a.z),new Vector2(v.x,v.z))/resolution));
            for(int s=1;s<=n;s++){
                var q=Vector3.Lerp(a,v,s/(float)n);
                length+=Vector3.Distance(preview[preview.Count-1],q);
                preview.Add(q);
            }
        }
    }
}
