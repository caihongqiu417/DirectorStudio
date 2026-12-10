using System;
using UnityEngine;
using UnityEngine.SceneManagement;

namespace CinematicDirector
{
    public sealed partial class MapWorkbench
    {
        readonly Transform perspectiveRoot;
        Camera editingCamera;
        int imageTool, imageAsset;
        float imageOpacity = .52f;
        string perspectiveStatus;
        static readonly string[] ImageModes = { "关闭", "叠图对齐", "点图放置", "复核落点", "描边估焦", "左右对照", "两图定位" };
        float referenceSplit = .5f;

        public void SetReferenceCamera(Camera output) => editingCamera = output;

        internal static Rect FitReference(Rect frame,float imageAspect)
        {
            float w = Mathf.Min(frame.width,frame.height*imageAspect);
            float h = w/imageAspect;
            return new Rect(frame.center.x-w*.5f,frame.center.y-h*.5f,w,h);
        }

        internal void DrawReferenceSplitControl()
        {
            GUILayout.Label("左边原画，右边舞台");
            referenceSplit=GUILayout.HorizontalSlider(referenceSplit,0f,1f);
        }

        internal void DrawReferenceSplit(Rect frame,MapReferenceView view)
        {
            if (Event.current.type!=EventType.Repaint || referenceSplit<=0f) return;
            var area=FitReference(frame,(float)view.width/view.height);
            var cut=new Rect(area.x,area.y,area.width*referenceSplit,area.height);
            // 整张画一直用同一个像素尺寸绘制，只让裁剪边界移动。
            GUI.BeginGroup(cut);
            GUI.DrawTexture(new Rect(0,0,area.width,area.height),GetReferenceTexture(view.id));
            GUI.EndGroup();
            if (referenceSplit<1f) Fill(new Rect(cut.xMax-1,cut.y,2,cut.height),Color.white);
        }

        public bool BindReferenceCamera(string viewId,Camera output)
        {
            var view = Data.referenceViews.Find(v=>v.id==viewId);
            if (view == null || !output) return false;
            // 同样的原画可能比视口窄。锁定用户实际对齐的画幅，保留照片四边的投影。
            Rect gate = FitReference(new Rect(0,0,output.aspect,1),(float)view.width/view.height);
            gate.x /= output.aspect; gate.width /= output.aspect;
            // 在镜头前方一米处取画幅两角。透视的每米视锥与正交的固定宽高共用这份标定。
            Vector3 lower=output.transform.InverseTransformPoint(output.ViewportToWorldPoint(new Vector3(gate.xMin,gate.yMin,1f)));
            Vector3 upper=output.transform.InverseTransformPoint(output.ViewportToWorldPoint(new Vector3(gate.xMax,gate.yMax,1f)));
            RememberReferences();
            view.camera = new MapReferenceCamera {
                version=1, position=perspectiveRoot.InverseTransformPoint(output.transform.position),
                rotation=Quaternion.Inverse(perspectiveRoot.rotation)*output.transform.rotation,
                verticalFov=output.fieldOfView, aspect=output.aspect, orthographic=output.orthographic,
                orthographicSize=output.orthographicSize, nearClip=output.nearClipPlane, farClip=output.farClipPlane,
                lowerLeft=new Vector2(lower.x,lower.y),upperRight=new Vector2(upper.x,upper.y),
                edges=view.camera?.edges ?? Array.Empty<ReferenceImageLine>()
            };
            return true;
        }

        /// <summary>从参考图片的落脚点向当前地图查询首个真实碰撞。前景道具和场外天空均不能作为地面。</summary>
        public bool PlaceFromReference(string viewId,Vector2 uv,string assetId,out MapPlacement placed,out string reason)
        {
            placed = null;
            var view = Data.referenceViews.Find(v=>v.id==viewId);
            var lens = view?.camera;
            if (lens == null || lens.version == 0) { reason="先对齐画面并绑定镜头。"; return false; }
            if (!InsideUnit(uv)) { reason="落点在原画外。"; return false; }
            if (!objects.Known(assetId)) { reason="请选择已有的摆件。"; return false; }

            Ray ray = ReferenceRay(lens,uv,out float distance);
            var physics = perspectiveRoot.gameObject.scene.GetPhysicsScene();
            Physics.SyncTransforms();
            if (!physics.Raycast(ray.origin,ray.direction,out var hit,distance,Physics.DefaultRaycastLayers,QueryTriggerInteraction.Ignore))
            { reason="这条视线没有碰到场景地面。"; return false; }
            if (!stage.IsSupport(hit.collider))
            { reason="落点被「"+hit.collider.name+"」遮住；请在可见地面点选。";return false; }
            placed = PlaceObject(assetId,stage.Local(hit.point));
            reason="已放置"+objects.Title(assetId)+"。";
            return true;
        }

        Ray ReferenceRay(MapReferenceCamera lens,Vector2 uv,out float distance)
        {
            float x = Mathf.Lerp(lens.lowerLeft.x,lens.upperRight.x,uv.x);
            float y = Mathf.Lerp(lens.lowerLeft.y,lens.upperRight.y,uv.y);
            Vector3 FromLens(float z)
            {
                float extent = lens.orthographic ? 1f : z;
                var offset = new Vector3(x*extent,y*extent,z);
                return perspectiveRoot.TransformPoint(lens.position)+perspectiveRoot.rotation*(lens.rotation*offset);
            }
            Vector3 near = FromLens(lens.nearClip);
            Vector3 segment = FromLens(lens.farClip)-near;
            distance=segment.magnitude;
            return new Ray(near,segment.normalized);
        }

        /// <summary>把当前摆件的底部投回一幅已经绑定镜头的参考图，返回以左下为原点的归一化图像坐标。</summary>
        public bool ProjectPlacementToReference(string viewId,string placementId,out Vector2 uv)
        {
            uv=default;
            var lens = Data.referenceViews.Find(v=>v.id==viewId)?.camera;
            if (lens == null || lens.version == 0 || !LocatePlacement(placementId,out var pose)) return false;
            return ProjectToReference(lens,pose.position,out uv) && InsideUnit(uv);
        }

        bool ProjectToReference(MapReferenceCamera lens,Vector3 world,out Vector2 uv)
        {
            uv=default;
            var center = perspectiveRoot.TransformPoint(lens.position);
            var local = Quaternion.Inverse(perspectiveRoot.rotation*lens.rotation)*(world-center);
            if (local.z < lens.nearClip || local.z > lens.farClip) return false;
            float z = lens.orthographic ? 1f : local.z;
            uv = new Vector2((local.x/z-lens.lowerLeft.x)/(lens.upperRight.x-lens.lowerLeft.x),
                             (local.y/z-lens.lowerLeft.y)/(lens.upperRight.y-lens.lowerLeft.y));
            return true;
        }

        void DrawPerspectiveEditor(MapReferenceView view)
        {
            if (view.purpose!="透视" && view.purpose!="气氛") return;
            GUILayout.Label("从这张原画摆景");
            imageTool=GUILayout.SelectionGrid(imageTool,ImageModes,2);
            if (imageTool==0) return;
            if (imageTool==6) DrawLandmarkEditor(view);
            else if (imageTool==5) DrawReferenceSplitControl();
            else if (imageTool==4) DrawFocalEditor(view);
            else if (imageTool==1)
            {
                GUILayout.Label("调镜头，让地面和地标与叠图重合。");
                imageOpacity=GUILayout.HorizontalSlider(imageOpacity,0,1);
                if (GUILayout.Button(view.camera?.version==1 ? "用当前镜头重新对齐" : "绑定当前镜头"))
                {
                    if (BindReferenceCamera(view.id,editingCamera)) perspectiveStatus="已绑定这张图的视角。";
                }
            }
            else if (view.camera?.version!=1) GUILayout.Label("先选「叠图对齐」绑定这张图的镜头。");
            else if (imageTool==2)
            {
                var keys=objects.Keys;
                imageAsset=GUILayout.SelectionGrid(Mathf.Clamp(imageAsset,0,keys.Count-1),keys.ConvertAll(objects.Title).ToArray(),3);
                GUILayout.Label("在大图上点摆件与地面相接的位置。");
            }
            else
            {
                GUILayout.Label("选择摆件，再点原画中它应当落脚的位置。");
                foreach (var p in Data.placements)
                {
                    string label=objects.Title(p.assetId)+" · "+p.id.Substring(0,6);
                    if (GUILayout.Toggle(selectedObject==p.id,label,GUI.skin.button) && selectedObject!=p.id) SelectPlacement(p);
                }
                if (selectedObject!=null && ProjectPlacementToReference(view.id,selectedObject,out var uv))
                {
                    var mark=view.marks.Find(m=>m.name==FootMark(selectedObject));
                    if (mark!=null)
                    {
                        float error=Vector2.Scale(uv-mark.uv,new Vector2(view.width,view.height)).magnitude;
                        GUILayout.Label("投影离标注 "+error.ToString("0.0")+" 原图像素");
                    }
                }
            }
            if (!string.IsNullOrEmpty(perspectiveStatus)) GUILayout.Label(perspectiveStatus);
        }

        static string FootMark(string id) => "落点 · "+id;

        bool DrawPerspectiveViewport(Rect rect,Camera output)
        {
            editingCamera=output;
            var view=SelectedReferenceView;
            if (!boardOpen || !output || view==null || imageTool==0 ||
                (view.purpose!="透视" && view.purpose!="气氛")) return false;
            if (imageTool==SingleViewMode)
            {
                DrawSingleViewViewport(rect,view);
                return true;
            }
            if (imageTool==6)
            {
                DrawLandmarkViewport(rect,output,view);
                return true;
            }
            if (imageTool==5)
            {
                DrawReferenceSplit(rect,view);
                return true;
            }
            var area=FitReference(rect,(float)view.width/view.height);
            var e=Event.current;
            if (e.type==EventType.Repaint)
            {
                if (imageTool!=1) Fill(rect,Color.black);
                var previous=GUI.color;
                GUI.color=new Color(1,1,1,imageTool==1 ? imageOpacity : 1);
                GUI.DrawTexture(area,GetReferenceTexture(view.id));
                GUI.color=previous;
                if (imageTool==3 && selectedObject!=null && ProjectPlacementToReference(view.id,selectedObject,out var point))
                {
                    void Mark(Vector2 uv,Color color)
                    {
                        Vector2 p=new Vector2(area.x+uv.x*area.width,area.yMax-uv.y*area.height);
                        Fill(new Rect(p.x-7,p.y-1,14,2),color);
                        Fill(new Rect(p.x-1,p.y-7,2,14),color);
                    }
                    var expected=view.marks.Find(m=>m.name==FootMark(selectedObject));
                    Mark(point,Color.cyan);if(expected!=null)Mark(expected.uv,new Color(1,.65f,.15f));
                }
            }
            if (imageTool==4) { DrawFocalLines(area,view); return true; }
            if (imageTool!=1 && e.type==EventType.MouseDown && e.button==0 && area.Contains(e.mousePosition))
            {
                var uv=new Vector2((e.mousePosition.x-area.x)/area.width,(area.yMax-e.mousePosition.y)/area.height);
                if (imageTool==2)
                {
                    var keys=objects.Keys;
                    PlaceFromReference(view.id,uv,keys[Mathf.Clamp(imageAsset,0,keys.Count-1)],out _,out perspectiveStatus);
                }
                else if (selectedObject!=null && view.camera?.version==1)
                {
                    MarkReference(view.id,FootMark(selectedObject),uv);
                    perspectiveStatus="蓝色为三维投影，橙色为图上标注。";
                }
                e.Use();
            }
            return true;
        }
    }
}
