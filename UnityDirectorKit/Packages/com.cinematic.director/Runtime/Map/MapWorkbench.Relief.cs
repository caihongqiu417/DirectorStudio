using System.Collections.Generic;
using UnityEngine;

namespace CinematicDirector
{
    public sealed partial class MapWorkbench
    {
        readonly List<Vector3> reliefLines=new List<Vector3>();

        // 左右相邻的预览采样点连线。预览只画辅助线，保存、录制和碰撞都继续读已应用的地面。
        float PrepareReliefPreview(MapData preview,MapRegion edit)
        {
            reliefLines.Clear();
            var bounds=new Bounds(new Vector3(edit.outline[0].x,0f,edit.outline[0].y),Vector3.zero);
            foreach(var p in edit.outline)bounds.Encapsulate(new Vector3(p.x,0f,p.y));
            float grid=WidthMeters/MapStage.Cells;
            float step=grid*Mathf.Max(1,Mathf.CeilToInt(Mathf.Max(bounds.size.x,bounds.size.z)/(grid*15f)));
            float inset=MapStage.ReliefInset(WidthMeters);
            float peak=0f,half=WidthMeters*.5f;
            // 判断真实网格顶点能否变形，选区小于网格单元时不保存一层空操作。
            for(int z=Mathf.Max(0,Mathf.CeilToInt((bounds.min.z+half)/grid));z<=MapStage.Cells && z*grid-half<=bounds.max.z;z++)
                for(int x=Mathf.Max(0,Mathf.CeilToInt((bounds.min.x+half)/grid));x<=MapStage.Cells && x*grid-half<=bounds.max.x;x++)
                {
                    var p=new Vector2(x*grid-half,z*grid-half);
                    peak=Mathf.Max(peak,Mathf.Abs(Delta(p)));
                }
            for(float z=bounds.min.z;z<=bounds.max.z;z+=step)
                for(float x=bounds.min.x;x<=bounds.max.x;x+=step)
                {
                    if(!Point(x,z,out var start))continue;
                    if(Point(x+step,z,out var right)){reliefLines.Add(start);reliefLines.Add(right);}
                    if(Point(x,z+step,out var forward)){reliefLines.Add(start);reliefLines.Add(forward);}
                }
            return peak;

            float Delta(Vector2 p)
            {
                MapLayout.At(Data,Data.topology,p,out _,inset,out float before);
                MapLayout.At(preview,preview.topology,p,out _,inset,out float after);
                return after-before;
            }

            bool Point(float x,float z,out Vector3 point)
            {
                var p=new Vector2(x,z);
                point=default;
                if(!MapLayout.Contains(edit.outline,p))return false;
                point=stage.TerrainPoint(p,Delta(p));
                return true;
            }
        }

        void DrawReliefPreview(Rect rect,Camera camera)
        {
            if(Event.current.type!=EventType.Repaint)return;
            var color=proposal.heightDeltaMeters>0f ? Accent:new Color(.38f,.85f,1f);
            for(int i=0;i<reliefLines.Count;i+=2)
            {
                Vector3 a=camera.WorldToViewportPoint(reliefLines[i]),b=camera.WorldToViewportPoint(reliefLines[i+1]);
                if(a.z<=0 || b.z<=0)continue;
                Vector2 from=new Vector2(rect.x+a.x*rect.width,rect.y+(1f-a.y)*rect.height);
                Vector2 to=new Vector2(rect.x+b.x*rect.width,rect.y+(1f-b.y)*rect.height);
                if(!rect.Contains(from)||!rect.Contains(to))continue;
                var matrix=GUI.matrix;
                GUIUtility.RotateAroundPivot(Vector2.SignedAngle(Vector2.right,to-from),from);
                Fill(new Rect(from.x,from.y,Vector2.Distance(from,to),1.25f),color);
                GUI.matrix=matrix;
            }
        }
    }
}
