using System;
using UnityEngine;

namespace CinematicDirector
{
    public sealed partial class MapWorkbench
    {
        float pickErrorPixels=2;
        string focalDragView;
        int focalLineIndex,focalEndpoint;
        ReferenceImageLine dragLine;
        static readonly string[] EdgeLabels={"A1","A2","B1","B2"};

        void DrawFocalEditor(MapReferenceView view)
        {
            var lines=view.camera?.edges ?? Array.Empty<ReferenceImageLine>();
            GUILayout.Label("例如看同一幢房子的两面墙。A 组描两条沿左墙走的横边，B 组描两条沿右墙走的横边。");
            GUILayout.Label("两组方向在现实中成直角。估算假定主点居中、像素为方形且镜头无明显畸变。");
            if (lines.Length<4) GUILayout.Label("在大图拖出 "+EdgeLabels[lines.Length]+"，尽量贴住较长的直边。");
            else GUILayout.Label("拖任一端点可修正描线。");
            if (lines.Length>0 && GUILayout.Button("撤去最后一条线"))
            {
                var next=new ReferenceImageLine[lines.Length-1];
                Array.Copy(lines,next,next.Length);
                SetReferenceFocalEdges(view.id,next);
                return;
            }
            if (!editingCamera || lines.Length!=4) return;
            if (!EstimateReferenceFocal(view.id,editingCamera.aspect,pickErrorPixels,out var value))
            {
                GUILayout.Label(value.reason);
                return;
            }
            float mm=Camera.FieldOfViewToFocalLength(value.verticalFov,24);
            GUILayout.Label($"估计焦距 {mm:0.0} mm（画幅高 24 mm），垂直视角 {value.verticalFov:0.0}°");
            GUILayout.Label($"单一端点偏移 {pickErrorPixels:0.#} 原图像素时，试算视角为 {value.minVerticalFov:0.0}° 至 {value.maxVerticalFov:0.0}°。");
            GUILayout.BeginHorizontal();
            if (GUILayout.Button("应用到镜头")) ApplyEstimatedReferenceFocal(view.id,pickErrorPixels,false,out perspectiveStatus);
            if (GUILayout.Button("应用并绑定原画")) ApplyEstimatedReferenceFocal(view.id,pickErrorPixels,true,out perspectiveStatus);
            GUILayout.EndHorizontal();
        }

        void DrawFocalLines(Rect area,MapReferenceView view)
        {
            var lines=view.camera?.edges ?? Array.Empty<ReferenceImageLine>();
            var e=Event.current;
            int id=GUIUtility.GetControlID(0x466f63,FocusType.Passive);
            bool dragging=GUIUtility.hotControl==id && focalDragView==view.id;
            Vector2 Screen(Vector2 uv)=>new Vector2(area.x+uv.x*area.width,area.yMax-uv.y*area.height);
            Vector2 Image(Vector2 p)=>new Vector2(Mathf.Clamp01((p.x-area.x)/area.width),Mathf.Clamp01((area.yMax-p.y)/area.height));
            pickErrorPixels=Mathf.Max(1f,2*view.width/Mathf.Max(1,area.width));
            if (e.type==EventType.Repaint)
            {
                int count=dragging ? Mathf.Max(lines.Length,focalLineIndex+1) : lines.Length;
                for (int i=0;i<count;i++)
                {
                    var edge=dragging && i==focalLineIndex ? dragLine : lines[i];
                    Color tint=i<2 ? new Color(.24f,.91f,1f) : new Color(1f,.65f,.2f);
                    Stroke(new[]{edge.start,edge.end},Screen,tint,false);
                    Vector2 start=Screen(edge.start),end=Screen(edge.end);
                    Fill(new Rect(start.x-4,start.y-4,8,8),tint);
                    Fill(new Rect(end.x-4,end.y-4,8,8),tint);
                    GUI.Label(new Rect(start.x+5,start.y-22,40,24),EdgeLabels[i]);
                }
            }
            if (e.type==EventType.MouseDown && e.button==0 && area.Contains(e.mousePosition))
            {
                focalLineIndex=lines.Length;focalEndpoint=1;
                float best=100f;
                for (int i=0;i<lines.Length;i++)
                {
                    for (int k=0;k<2;k++)
                    {
                        float d=(e.mousePosition-Screen(k==0 ? lines[i].start : lines[i].end)).sqrMagnitude;
                        if (d<=best) {best=d;focalLineIndex=i;focalEndpoint=k;}
                    }
                }
                if (focalLineIndex==4) return;
                dragLine=focalLineIndex==lines.Length ? new ReferenceImageLine(Image(e.mousePosition),Image(e.mousePosition)) : lines[focalLineIndex];
                GUIUtility.hotControl=id;focalDragView=view.id;e.Use();
            }
            else if (dragging && (e.type==EventType.MouseDrag || e.rawType==EventType.MouseUp))
            {
                Vector2 uv=Image(e.mousePosition);
                if (focalEndpoint==0) dragLine.start=uv; else dragLine.end=uv;
                if (e.rawType==EventType.MouseUp)
                {
                    if ((Screen(dragLine.start)-Screen(dragLine.end)).sqrMagnitude>4f)
                    {
                        var next=new ReferenceImageLine[Mathf.Max(lines.Length,focalLineIndex+1)];
                        Array.Copy(lines,next,lines.Length);
                        next[focalLineIndex]=dragLine;SetReferenceFocalEdges(view.id,next);
                        perspectiveStatus="";
                    }
                    GUIUtility.hotControl=0;focalDragView=null;
                }
                e.Use();
            }
        }
    }
}
