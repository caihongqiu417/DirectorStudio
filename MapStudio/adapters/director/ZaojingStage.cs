// Place next to the Director runtime. This does not modify ProjectFiles,
// SetDesigner, or the native workbench. Only checks the imported static pose.
using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using UnityEngine;

internal sealed class ZaojingStage
{
#pragma warning disable 0649
    [Serializable] internal sealed class Marker { public string id; public string[] tags; public Vector3 position; }
    [Serializable] sealed class Part { public string id; public bool round; public float yaw; public Vector3 center,size; }
    [Serializable] sealed class Stage {
        public string format,worldId;
        public StageProp[] objects;
        public Marker[] markers;
        public Part[] obstacles;
        public string[] missing;
    }
#pragma warning restore 0649
    readonly Stage data;
    readonly RouteBlocker[] boxes;
    internal string WorldId=>data.worldId;
    internal IReadOnlyList<Marker> Markers=>data.markers;
    internal int PartCount=>boxes.Length;

    // Re-read against a snapshot before preview and before approval. Stale
    // wall coordinates are unsafe after editing or replacing a prop.
    internal static ZaojingStage Read(string document,DirectorProject snapshot){
        var path=Path.Combine(Path.GetDirectoryName(document),"Credits","ZaojingStage.txt");
        var stage=JsonUtility.FromJson<Stage>(File.ReadAllText(path));
        if(stage==null||stage.format!="zaojing/director-stage@1")throw new InvalidDataException("Unsupported stage");
        if(stage.missing.Length!=0)
            throw new InvalidDataException("Missing collision volumes: "+string.Join(", ",stage.missing));
        var live=snapshot.props.ToDictionary(p=>p.id);
        if(stage.objects.Length!=live.Count)throw new InvalidDataException("Prop count changed");
        foreach(var p in stage.objects){
            if(!live.TryGetValue(p.id,out var q)||p.asset!=q.asset||p.walkSurface!=q.walkSurface||
                (p.position-q.position).sqrMagnitude>1e-8f||(p.scale-q.scale).sqrMagnitude>1e-8f||
                Quaternion.Angle(Quaternion.Euler(p.rotation),Quaternion.Euler(q.rotation))>.1f||
                q.terrainFollow||q.motion?.Count>0||q.physics?.enabled==true||q.wear?.Count>0)
                throw new InvalidDataException("Regenerate stage collision for "+p.id);
        }
        if(stage.obstacles.Any(o=>!live.ContainsKey(o.id)))throw new InvalidDataException("Orphan obstacle");
        return new ZaojingStage(stage);
    }
    ZaojingStage(Stage data){
        this.data=data;
        boxes=data.obstacles.Select(o=>o.round?null:RouteBlocker.FromBox(new Bounds(Vector3.zero,o.size),
            Matrix4x4.TRS(o.center,Quaternion.Euler(0,o.yaw,0),Vector3.one))).ToArray();
    }

    // Call for each sampled interval with actual StageWalkGround mesh heights.
    // This tests solid clearances only. Grade, water and traversal rules stay
    // with the client's navigation graph. A raised lintel is not a solid door.
    internal string Blocker(Vector3 start,Vector3 end,float radius,float height){
        if(!(radius>0&&height>=2*radius))throw new ArgumentOutOfRangeException("radius");
        var a=new Vector2(start.x,start.z);
        var b=new Vector2(end.x,end.z);
        var bottom=Mathf.Min(start.y,end.y);
        var head=Mathf.Max(start.y,end.y)+height;
        for(int i=0;i<boxes.Length;i++){
            var o=data.obstacles[i];
            if(o.center.y+o.size.y*.5f<=bottom||o.center.y-o.size.y*.5f>=head)continue;
            if(o.round){
                var c=new Vector2(o.center.x,o.center.z);
                var d=b-a;
                var near=d.sqrMagnitude>0?a+d*Mathf.Clamp01(Vector2.Dot(c-a,d)/d.sqrMagnitude):a;
                if(Vector2.Distance(c,near)<o.size.x*.5f+radius)return o.id;
            }else if(boxes[i].Touches(a,b,radius))return o.id;
        }
        return null;
    }
}
