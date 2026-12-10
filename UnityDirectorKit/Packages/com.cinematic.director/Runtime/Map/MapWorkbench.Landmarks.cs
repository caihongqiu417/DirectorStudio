using System;
using System.Collections.Generic;
using UnityEngine;

namespace CinematicDirector
{
    /// <summary>由两条参考视线估计的世界位置，以及该位置投回两幅原画时与作者标点的像素距离。</summary>
    public struct ReferenceLandmark
    {
        public Vector3 world;
        public float firstErrorPixels, secondErrorPixels, rayGapMeters, angleDegrees;
    }

    public sealed partial class MapWorkbench
    {
        string otherReferenceId, landmarkName, measureTo;
        bool measureLandmarks;

        /// <summary>两幅图须已绑定相机并标记同名的点。只读当前机位和标记，不改原图、舞台或工程。</summary>
        public bool TryLocateReferenceMark(string firstId,string secondId,string name,out ReferenceLandmark result,out string reason)
        {
            result=default;
            var first=Data.referenceViews.Find(v=>v.id==firstId);
            var second=Data.referenceViews.Find(v=>v.id==secondId);
            if(first==second || first?.camera?.version!=1 || second?.camera?.version!=1)
            { reason="请分别给两张图绑定不同机位。"; return false; }
            var a=first.marks.Find(m=>!m.hasBox && m.name==name);
            var b=second.marks.Find(m=>!m.hasBox && m.name==name);
            if(a==null || b==null){reason="请在两张图上给同一个点标同名地标。";return false;}

            var rayA=ReferenceRay(first.camera,a.uv,out float lengthA);
            var rayB=ReferenceRay(second.camera,b.uv,out float lengthB);
            var normal=Vector3.Cross(rayA.direction,rayB.direction);
            float squaredSine=normal.sqrMagnitude;
            if(squaredSine<1e-8f){reason="两条视线近乎平行，请用更偏向侧面的机位。";return false;}

            // 找两条视线间最短连线。对不完全吻合的画取连线中点，把误差留给导演看。
            var baseline=rayB.origin-rayA.origin;
            float alongA=Vector3.Dot(Vector3.Cross(baseline,rayB.direction),normal)/squaredSine;
            float alongB=Vector3.Dot(Vector3.Cross(baseline,rayA.direction),normal)/squaredSine;
            var pointA=rayA.GetPoint(alongA);
            var pointB=rayB.GetPoint(alongB);
            var world=(pointA+pointB)*.5f;
            if(alongA<0 || alongA>lengthA || alongB<0 || alongB>lengthB ||
                !ProjectToReference(first.camera,world,out var projectedA) || !ProjectToReference(second.camera,world,out var projectedB))
            {reason="交会点在镜头可见距离之外，请复核机位和标点。";return false;}

            result.world=world;
            result.rayGapMeters=Vector3.Distance(pointA,pointB);
            result.angleDegrees=Mathf.Asin(Mathf.Clamp01(normal.magnitude))*Mathf.Rad2Deg;
            result.firstErrorPixels=Vector2.Scale(projectedA-a.uv,new Vector2(first.width,first.height)).magnitude;
            result.secondErrorPixels=Vector2.Scale(projectedB-b.uv,new Vector2(second.width,second.height)).magnitude;
            reason=null;
            return true;
        }

        /// <summary>在地标正下方放置已有摆件；底座高度随作品中的地形和路面变化，可以从地图页撤销。</summary>
        public bool PlaceAtReferenceGround(string firstId,string secondId,string name,string assetId,out MapPlacement placed,out string reason)
        {
            placed=null;
            if(!TryLocateReferenceMark(firstId,secondId,name,out var mark,out reason))return false;
            if(!objects.Known(assetId)){reason="请选择已有的摆件。";return false;}
            var position=stage.Local(mark.world);
            if(Mathf.Abs(position.x)>WidthMeters*.5f || Mathf.Abs(position.y)>WidthMeters*.5f)
            {reason="地标在舞台边界外。";return false;}
            placed=PlaceObject(assetId,position);
            reason="已放置"+objects.Title(assetId)+"。";
            return true;
        }

        void DrawLandmarkEditor(MapReferenceView first)
        {
            if(first.camera?.version!=1){GUILayout.Label("先在「叠图对齐」绑定这张图的镜头。");return;}
            var views=Data.referenceViews.FindAll(v=>v!=first && v.camera?.version==1);
            if(views.Count==0){GUILayout.Label("再加一张从另一方向画的图，并绑定它的镜头。");return;}
            otherReferenceId=ViewChoice("另一张参考图",views,otherReferenceId);
            var other=views.Find(v=>v.id==otherReferenceId);
            var common=new List<string>();
            foreach(var m in first.marks)
                if(!m.hasBox && other.marks.Exists(n=>!n.hasBox && n.name==m.name)) common.Add(m.name);
            if(common.Count==0){GUILayout.Label("在两张图上各标一次同一处细节，例如门槛左端。第二张图可点「选已有地标名」。",WrapStyle());return;}

            var names=common.ToArray();
            GUILayout.Label("定位哪个地标");
            landmarkName=names[BoardChoices(Mathf.Max(0,Array.IndexOf(names,landmarkName)),names,3)];
            if(!TryLocateReferenceMark(first.id,other.id,landmarkName,out var landmark,out var reason))
            {GUILayout.Label(reason,WrapStyle());return;}
            var local=perspectiveRoot.InverseTransformPoint(landmark.world);
            GUILayout.Label($"舞台位置　X {local.x:0.##}　Y {local.y:0.##}　Z {local.z:0.##} 米");
            GUILayout.Label($"投回两图各差 {landmark.firstErrorPixels:0.#}、{landmark.secondErrorPixels:0.#} 像素　视线夹角 {landmark.angleDegrees:0.#}°");
            GUILayout.Label("两个机位越接近同一直线，纵深越难判断。",WrapStyle());
            if(common.Count>1)
            {
                measureLandmarks=GUILayout.Toggle(measureLandmarks,"量到另一地标",GUI.skin.button);
                if(measureLandmarks)
                {
                    var targets=common.FindAll(n=>n!=landmarkName).ToArray();
                    measureTo=targets[BoardChoices(Mathf.Max(0,Array.IndexOf(targets,measureTo)),targets,3)];
                    if(TryLocateReferenceMark(first.id,other.id,measureTo,out var end,out reason))
                        GUILayout.Label($"两点相距 {Vector3.Distance(landmark.world,end.world):0.##} 米");
                    else GUILayout.Label(reason);
                }
            }
            if(Mathf.Abs(local.x)>WidthMeters*.5f || Mathf.Abs(local.z)>WidthMeters*.5f)
            {GUILayout.Label("这个地标在当前舞台边界外。");return;}
            var keys=objects.Keys;
            imageAsset=BoardChoices(Mathf.Clamp(imageAsset,0,keys.Count-1),keys.ConvertAll(objects.Title).ToArray(),3);
            if(GUILayout.Button("在地标下方地面放置"+objects.Title(keys[imageAsset])))
                PlaceAtReferenceGround(first.id,other.id,landmarkName,keys[imageAsset],out _,out perspectiveStatus);
        }

        void DrawLandmarkViewport(Rect frame,Camera output,MapReferenceView view)
        {
            if(Event.current.type!=EventType.Repaint ||
                !TryLocateReferenceMark(view.id,otherReferenceId,landmarkName,out var mark,out _))return;
            var p=output.WorldToViewportPoint(mark.world);
            if(p.z<output.nearClipPlane || !InsideUnit(new Vector2(p.x,p.y)))return;
            var pixel=new Vector2(frame.x+p.x*frame.width,frame.yMax-p.y*frame.height);
            Fill(new Rect(pixel.x-7,pixel.y-1,14,2),Accent);
            Fill(new Rect(pixel.x-1,pixel.y-7,2,14),Accent);
            GUI.Label(new Rect(pixel.x+9,pixel.y-15,150,30),landmarkName);
        }
    }
}
