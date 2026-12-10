using System;
using System.Collections.Generic;
using System.IO;
using UnityEngine;
using UnityEngine.SceneManagement;
using Object=UnityEngine.Object;

namespace CinematicDirector
{
    public sealed partial class MapWorkbench
    {
        public void PreviewWalk(int resultIndex)=>walks.Preview(resultIndex);
    }

    [Serializable]
    public sealed class MapWalkResult
    {
        public string laneId,laneName,direction,reason,obstacle;
        public bool reached;
        public float lengthMetres,walkedMetres,stoppedAtMetres,radiusMetres;
        public Vector3 lastSupported,blockedPosition;
        public int supportRays,bodySweeps,bodyOverlaps;
    }

    internal sealed class MapWalkthrough : IDisposable
    {
        const float Height=1.80f,Step=.16f,MaxStep=.32f;
        sealed class Trace
        {
            public MapWalkResult report;
            public readonly List<Vector3> path=new List<Vector3>();
            public readonly List<float> distances=new List<float>();
        }
        [Serializable] sealed class Export {public List<MapWalkResult> results;}
        readonly Transform stage,actorsRoot;
        readonly MapStage map;
        readonly PhysicsScene world;
        readonly Collider[] overlap=new Collider[64];
        readonly RaycastHit[] hits=new RaycastHit[64];
        readonly List<Trace> traces=new List<Trace>();
        readonly List<MapWalkResult> reports=new List<MapWalkResult>();
        CastWorkbench cast;
        CastPerformer scout;
        GameObject barrier;
        Material barrierMaterial;
        LineRenderer endpoint;
        Material endpointMaterial;
        int endpointSelection=-1;
        bool expanded;
        int selected;
        string appearance="Knight";
        float time,speed=4f,radius=.22f;
        string exportStatus="";

        internal MapWalkthrough(Transform stageRoot,MapStage stageMap)
        {
            stage=stageRoot;map=stageMap;world=stageRoot.gameObject.scene.GetPhysicsScene();
            actorsRoot=new GameObject("试走演员").transform;actorsRoot.SetParent(stageRoot,false);
        }

        public void MapChanged()
        {
            ClearBarrier();
            traces.Clear();reports.Clear();selected=0;
            if(scout!=null) scout.Root.gameObject.SetActive(false);
            if(endpoint)endpoint.enabled=false;
            exportStatus="";
        }

        public IReadOnlyList<MapWalkResult> Validate(MapData data)
        {
            traces.Clear();reports.Clear();
            if(!data.HasTopology) return reports;
            Physics.SyncTransforms();
            endpointSelection=-1;
            foreach(var lane in data.topology.lanes)
                for(int dir=0;dir<2;dir++)
                {
                    var trace=Walk(lane,dir==1);
                    traces.Add(trace);reports.Add(trace.report);
                }
            selected=Mathf.Clamp(selected,0,Mathf.Max(0,traces.Count-1));
            Evaluate(time);
            return reports;
        }

        public void Preview(int resultIndex)
        {
            if(resultIndex<0 || resultIndex>=traces.Count)throw new ArgumentOutOfRangeException(nameof(resultIndex));
            selected=resultIndex;Evaluate(time);
        }

        Trace Walk(MapLane lane,bool reverse)
        {
            var result=new MapWalkResult{laneId=lane.id,laneName=lane.name,direction=reverse?"回程":"去程",
                lengthMetres=lane.length,radiusMetres=radius,reason="到达"};
            var trace=new Trace{report=result};
            int steps=Mathf.Max(1,Mathf.CeilToInt(lane.length/Step));
            for(int i=0;i<=steps;i++)
            {
                float t=(float)i/steps;
                Vector2 point=MapTopology.Sample(lane,reverse ? 1f-t:t,out var tangent);
                var at=stage.TransformPoint(new Vector3(point.x,0,point.y));
                result.blockedPosition=at;result.stoppedAtMetres=t*lane.length;
                if(lane.width+1e-4f<radius*2f){result.reason="路宽小于试走胶囊直径";return trace;}
                result.supportRays++;
                if(!map.WalkSupport(point,out var center)){result.reason="中心没有可承重的路面或桥面";return trace;}
                at=center.point;result.blockedPosition=at;
                Vector2 shoulder=new Vector2(-tangent.y,tangent.x)*radius;
                foreach(int side in Sides)
                {
                    result.supportRays++;
                    if(!map.WalkSupport(point+side*shoulder,out var foot))
                    {
                        result.reason="路面边缘不足以支撑双脚";return trace;
                    }
                    if(Mathf.Abs(foot.point.y-at.y)>MaxStep || foot.normal.y<.65f)
                    {
                        result.reason="路沿或桥头横坡超出跨步范围";return trace;
                    }
                }
                if(center.normal.y<.65f){result.reason="路面坡度过陡";return trace;}
                if(i>0)
                {
                    var from=trace.path[trace.path.Count-1];
                    if(Mathf.Abs(at.y-from.y)>MaxStep){result.reason="前方台阶过高或地面断开";return trace;}
                    Vector3 delta=at-from;
                    if(delta.sqrMagnitude>.00001f)
                    {
                        result.bodySweeps++;
                        int count=world.CapsuleCast(Low(from),High(from),radius,delta.normalized,hits,delta.magnitude,
                            Physics.AllLayers,QueryTriggerInteraction.Ignore);
                        for(int j=0;j<count;j++)
                            if(Blocker(hits[j].collider))
                            {
                                result.reason="身体移动途中受阻";result.obstacle=hits[j].collider.name;
                                result.blockedPosition=hits[j].point;return trace;
                            }
                    }
                }
                result.bodyOverlaps++;
                int near=world.OverlapCapsule(Low(at),High(at),radius,overlap,Physics.AllLayers,QueryTriggerInteraction.Ignore);
                for(int j=0;j<near;j++)
                    if(Blocker(overlap[j]))
                    {
                        result.reason="身体空间被占用";result.obstacle=overlap[j].name;
                        return trace;
                    }
                trace.path.Add(at);trace.distances.Add(result.stoppedAtMetres);
                result.lastSupported=at;result.walkedMetres=result.stoppedAtMetres;
            }
            result.reached=true;
            return trace;
        }

        static readonly int[] Sides={-1,1};
        Vector3 Low(Vector3 foot)=>foot+Vector3.up*(radius+.045f);
        Vector3 High(Vector3 foot)=>foot+Vector3.up*(Height-radius);
        bool Blocker(Collider c)=>c && !map.IsSupport(c) && !c.transform.IsChildOf(actorsRoot);

        public void Evaluate(float seconds)
        {
            time=seconds;
            if(traces.Count==0) return;
            var trace=traces[selected];
            if(endpointSelection!=selected) ShowEndpoint(trace.report);
            if(trace.path.Count==0){if(scout!=null)scout.Root.gameObject.SetActive(false);return;}
            if(scout==null)
            {
                if(cast==null)cast=new CastWorkbench(actorsRoot);
                scout=cast.AddActor(0,appearance,Vector3.zero);
                scout.Root.name="试走演员 / "+cast.AppearanceLabel(appearance);
            }
            scout.Root.gameObject.SetActive(true);
            float length=trace.report.walkedMetres;
            float ramp=Mathf.Min(.24f,length/speed);
            float decelerateAt=length/speed;
            float distance=length,gait=0f,t=Mathf.Max(0f,seconds);
            if(t<ramp)
            {
                gait=speed*t/ramp;distance=.5f*gait*t;
            }
            else if(t<decelerateAt)
            {
                distance=speed*(t-.5f*ramp);gait=speed;
            }
            else if(t<decelerateAt+ramp)
            {
                float remaining=decelerateAt+ramp-t;
                gait=speed*remaining/ramp;distance=length-.5f*gait*remaining;
            }
            int i=trace.distances.BinarySearch(distance);if(i<0)i=~i;
            int finish=Mathf.Clamp(i,0,trace.path.Count-1),start=Mathf.Max(0,finish-1);
            var a=trace.path[start];var b=trace.path[finish];
            float mix=finish==start ? 0f:Mathf.InverseLerp(trace.distances[start],trace.distances[finish],distance);
            Vector3 facing=b-a;
            if(facing.sqrMagnitude<.00001f && trace.path.Count>1) facing=trace.path[1]-trace.path[0];
            facing.y=0;
            scout.Root.SetPositionAndRotation(Vector3.Lerp(a,b,mix),
                facing.sqrMagnitude>.00001f ? Quaternion.LookRotation(facing):Quaternion.identity);
            scout.Sample(seconds,distance,gait);
        }

        void ShowEndpoint(MapWalkResult result)
        {
            if(!endpoint)
            {
                var go=new GameObject("试走终点");
                go.transform.SetParent(actorsRoot,false);
                endpoint=go.AddComponent<LineRenderer>();
                endpointMaterial=new Material(Shader.Find("Sprites/Default"));
                endpoint.sharedMaterial=endpointMaterial;endpoint.loop=true;
                endpoint.useWorldSpace=true;endpoint.positionCount=32;
            }
            Vector3 p=result.reached ? result.lastSupported:result.blockedPosition;
            p.y=map.HeightAtWorld(p)+.07f;
            endpoint.enabled=true;
            endpoint.startColor=endpoint.endColor=result.reached ? new Color(.19f,.89f,.55f):new Color(1f,.28f,.14f);
            endpoint.startWidth=endpoint.endWidth=.053f;
            for(int i=0;i<32;i++)
            {
                float a=Mathf.PI*2f*i/32f;
                endpoint.SetPosition(i,p+new Vector3(Mathf.Cos(a),0,Mathf.Sin(a))*(radius+.16f));
            }
            endpointSelection=selected;
        }

        public void SetBarrier(MapData data,int laneIndex,bool enabled)
        {
            ClearBarrier();
            if(enabled && data.HasTopology)
            {
                var lane=data.topology.lanes[Mathf.Clamp(laneIndex,0,data.topology.lanes.Count-1)];
                Vector2 p=MapTopology.Sample(lane,.5f,out var tangent);
                Vector3 point=stage.TransformPoint(new Vector3(p.x,0,p.y));point.y=map.HeightAtWorld(point);
                barrier=GameObject.CreatePrimitive(PrimitiveType.Cube);barrier.name="试走路障";
                barrier.transform.SetParent(stage,false);
                barrier.transform.SetPositionAndRotation(point+Vector3.up*.57f,
                    Quaternion.LookRotation(stage.TransformDirection(new Vector3(tangent.x,0,tangent.y))));
                barrier.transform.localScale=new Vector3(lane.width+.24f,1.14f,.32f);
                if(!barrierMaterial)barrierMaterial=new Material(Shader.Find("Standard")){color=new Color(.78f,.23f,.04f)};
                barrier.GetComponent<Renderer>().sharedMaterial=barrierMaterial;
            }
            Validate(data);
        }

        void ClearBarrier()
        {
            if(!barrier)return;
            barrier.SetActive(false);Object.Destroy(barrier);barrier=null;
        }

        public void DrawEditor(MapData data)
        {
            expanded=GUILayout.Toggle(expanded,"试走 · 双向通行检查",GUI.skin.button);
            if(!expanded)return;
            if(!data.HasTopology){GUILayout.Label("先点「新建路线」，在图上点起点和终点。");return;}
            if(cast==null)cast=new CastWorkbench(actorsRoot);
            if(GUILayout.Button("试走演员　"+cast.AppearanceLabel(appearance)))
            {
                int nextAppearance=0;
                for(int i=0;i<cast.AppearanceIds.Count;i++)
                    if(cast.AppearanceIds[i]==appearance){nextAppearance=(i+1)%cast.AppearanceIds.Count;break;}
                appearance=cast.AppearanceIds[nextAppearance];
                if(scout!=null){cast.RemoveActor(scout.Id);scout=null;}
                Evaluate(time);
            }
            GUILayout.BeginHorizontal();
            GUILayout.Label($"演员直径 {radius*2f:0.00} m",GUILayout.Width(136));
            float next=GUILayout.HorizontalSlider(radius,.15f,.5f);GUILayout.EndHorizontal();
            if(!Mathf.Approximately(next,radius))
            {
                radius=next;traces.Clear();reports.Clear();
                if(scout!=null)scout.Root.gameObject.SetActive(false);
                if(endpoint)endpoint.enabled=false;
            }
            GUILayout.BeginHorizontal();
            GUILayout.Label($"试走速度 {speed:0.0} m/s",GUILayout.Width(136));
            speed=GUILayout.HorizontalSlider(speed,.7f,8f);GUILayout.EndHorizontal();
            if(GUILayout.Button("试走所有路线 · 去程与回程")) Validate(data);
            if(traces.Count==0) return;
            for(int i=0;i<traces.Count;i++)
            {
                var r=traces[i].report;
                string state=r.reached?"到达":"受阻";
                if(GUILayout.Toggle(selected==i,$"{r.laneName} {r.direction}　{state}　{r.walkedMetres:0.0} m",GUI.skin.button) && selected!=i)
                    Preview(i);
            }
            var active=traces[selected].report;
            GUILayout.Label($"{active.reason} {active.obstacle}　{active.stoppedAtMetres:0.00} / {active.lengthMetres:0.00} m");
            Vector3 local=stage.InverseTransformPoint(active.reached ? active.lastSupported:active.blockedPosition);
            GUILayout.Label($"地图位置 X {local.x:0.00}　Z {local.z:0.00} m");
            GUILayout.Label($"播放演出或拖播放头观察演员。脚底射线 {active.supportRays}，身体扫掠 {active.bodySweeps}。");
            GUILayout.BeginHorizontal();
            if(GUILayout.Button("在所选路中段放路障")) SetBarrier(data,selected/2,true);
            if(barrier && GUILayout.Button("移走路障")) SetBarrier(data,selected/2,false);
            GUILayout.EndHorizontal();
            if(GUILayout.Button("导出通行回执"))
            {
                string path=Path.Combine(Application.persistentDataPath,"WalkResults.json");
                File.WriteAllText(path,JsonUtility.ToJson(new Export{results=reports},true));exportStatus=path;
            }
            if(!string.IsNullOrEmpty(exportStatus))GUILayout.Label(exportStatus);
            if(GUILayout.Button("结束试走")) MapChanged();
        }

        public void Dispose()
        {
            ClearBarrier();cast?.Dispose();if(barrierMaterial)Object.Destroy(barrierMaterial);
            if(endpointMaterial)Object.Destroy(endpointMaterial);
            if (actorsRoot) Object.Destroy(actorsRoot.gameObject);
        }
    }
}
