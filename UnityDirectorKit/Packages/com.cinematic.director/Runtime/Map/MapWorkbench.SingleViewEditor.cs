using System;
using System.Globalization;
using UnityEngine;

namespace CinematicDirector
{
    public sealed partial class MapWorkbench
    {
        const int SingleViewMode=7;
        static readonly string[] PointNames={"地平线起点","地平线终点","标尺起点","标尺终点","底角","宽边端点","深边端点","底角正上方"};
        internal Action<Pose,float,float> UseReferenceShot;
        MapReferenceView drawnView;
        SingleViewDrawing blockDrawing;
        string editedMass, massName, rulerText, lensText, depthText;
        int nextHandle=-1, heldHandle=-1;
        bool startPair, adjustLens, stageOnly;
        Vector2 pressedAt;

        void OpenSingleView(MapReferenceView view)
        {
            drawnView=view;
            var block=Data.referenceBlocks.Find(item=>item.id==view.singleViewBlockId && item.sourceViewId==view.id);
            editedMass=block?.id;
            stageOnly=false;
            nextHandle=heldHandle=-1;
            blockDrawing=GetSingleViewDrawing(view.id);
            massName=block?.name??"白模";
            ReadSingleViewFields();
        }

        void ReadSingleViewFields()
        {
            rulerText=blockDrawing.rulerMeters.ToString("0.###",CultureInfo.InvariantCulture);
            lensText=blockDrawing.verticalFov.ToString("0.###",CultureInfo.InvariantCulture);
            depthText=blockDrawing.depthMeters.ToString("0.###",CultureInfo.InvariantCulture);
        }

        int NextPoint()
        {
            if(nextHandle>=0)return nextHandle;
            for(int i=0;i<PointNames.Length;i++)
                if((blockDrawing.marked&(1<<i))==0 && !(i==6 && blockDrawing.manualDepth))return i;
            return -1;
        }

        void DrawSingleViewEditor(MapReferenceView view)
        {
            if(drawnView!=view) OpenSingleView(view);
            int point=NextPoint();
            string help=point==0?"在大图沿地平线拖一条线。":point==2?"沿地面上一段已知长度拖线，起点是舞台原点。":
                point>=0?"在大图点「"+PointNames[point]+"」。":"可拖动标记修正尺寸。";
            GUILayout.Label(stageOnly?"查看舞台，可用右键转动镜头。":help,WrapStyle());
            GUILayout.BeginHorizontal();
            GUILayout.Label("标尺长度（米）",GUILayout.Width(129));
            rulerText=BoardText(rulerText);
            if(GUILayout.Button("采用",GUILayout.Width(57)))SaveSingleNumbers();
            GUILayout.EndHorizontal();

            adjustLens=GUILayout.Toggle(adjustLens,"镜头与进深",GUI.skin.button);
            if(adjustLens)
            {
                bool estimated=GUILayout.Toggle(blockDrawing.useEstimatedFocal,"使用「描边估焦」的四条边");
                if(estimated!=blockDrawing.useEstimatedFocal){blockDrawing.useEstimatedFocal=estimated;SaveDrawing();}
                if(!estimated)
                {
                    lensText=MassField("原画垂直视角 °",lensText);
                    if(editingCamera && !editingCamera.orthographic && GUILayout.Button("沿用舞台镜头的视角"))
                    {
                        Rect gate=ReferenceGate(view);
                        float angle=2f*Mathf.Atan(Mathf.Tan(editingCamera.fieldOfView*Mathf.Deg2Rad*.5f)*gate.height);
                        lensText=(angle*Mathf.Rad2Deg).ToString("0.###",CultureInfo.InvariantCulture);
                        SaveSingleNumbers();
                    }
                }
                bool manual=GUILayout.Toggle(blockDrawing.manualDepth,"手动指定遮住的进深");
                if(manual!=blockDrawing.manualDepth){blockDrawing.manualDepth=manual;nextHandle=-1;SaveDrawing();}
                if(manual)
                {
                    depthText=MassField("进深（米）",depthText);
                    bool flip=GUILayout.Toggle(blockDrawing.flipDepth,"向宽边另一侧延伸");
                    if(flip!=blockDrawing.flipDepth){blockDrawing.flipDepth=flip;SaveDrawing();}
                }
                if(GUILayout.Button("应用镜头与尺寸")) SaveSingleNumbers();
            }

            if(point>=0 && blockDrawing.marked!=0 && GUILayout.Button("重画上一点"))
            {
                int previous=point-1;
                while(previous>=0 && (blockDrawing.marked&(1<<previous))==0)previous--;
                if(previous>=0)nextHandle=previous;
            }
            bool solved=TrySingleViewBlock(view.id,blockDrawing,out var geometry,out var reason);
            if(!solved)stageOnly=false;
            if(solved)
            {
                GUILayout.Label($"宽 {geometry.size.x:0.##}　高 {geometry.size.y:0.##}　深 {geometry.size.z:0.##} 米");
                GUILayout.Label($"按 {geometry.verticalFov:0.#}° 视角推算，投回原画偏差 {geometry.reprojectionErrorPixels:0.#} 像素。",WrapStyle());
                massName=MassField("名称",massName);
                if(GUILayout.Button(editedMass==null?"生成白模":"更新这个白模") && SaveSingleNumbers())
                {
                    var block=ApplySingleViewBlock(view.id,massName,blockDrawing,editedMass,out reason);
                    if(block!=null)
                    {
                        editedMass=block.id;
                        TrySingleViewBlock(view.id,blockDrawing,out geometry,out _);
                        SetSingleViewShot(view,geometry);
                        perspectiveStatus="已写入舞台，可从其他角度观察。";
                    }
                    else perspectiveStatus=reason;
                }
                GUILayout.BeginHorizontal();
                if(GUILayout.Button(stageOnly?"返回原画":"查看舞台"))
                {
                    stageOnly=!stageOnly;
                    if(stageOnly)SetSingleViewShot(view,geometry);
                }
                if(GUILayout.Button("再搭一块"))
                {
                    blockDrawing.marked &= 15;
                    editedMass=null;nextHandle=-1;stageOnly=false;massName="白模";
                    SaveDrawing();
                }
                GUILayout.EndHorizontal();
            }
            else if(point<0) GUILayout.Label(reason,WrapStyle());

            foreach(var block in Data.referenceBlocks)
            {
                if(block.sourceViewId!=view.id || block.singleViewDrawing==null)continue;
                if(block.id==editedMass)DrawBlockArt(block);
                else if(GUILayout.Button("编辑　"+block.name))
                {
                    editedMass=block.id;massName=block.name;blockDrawing=block.singleViewDrawing.Copy();
                    nextHandle=-1;stageOnly=false;ReadSingleViewFields();SaveDrawing();
                }
            }
            if(!string.IsNullOrEmpty(perspectiveStatus))GUILayout.Label(perspectiveStatus,WrapStyle());
        }

        bool SaveSingleNumbers()
        {
            bool Read(string input,out float value)=>float.TryParse(input,NumberStyles.Float,CultureInfo.InvariantCulture,out value) &&
                value>0 && !float.IsInfinity(value);
            if(!Read(rulerText,out float meters) || !Read(lensText,out float fov) || fov>=179 || !Read(depthText,out float depth))
            {perspectiveStatus="尺长和进深填正米数，视角须在 0° 和 179° 之间。";return false;}
            if(blockDrawing.rulerMeters==meters && blockDrawing.verticalFov==fov && blockDrawing.depthMeters==depth)return true;
            blockDrawing.rulerMeters=meters;blockDrawing.verticalFov=fov;blockDrawing.depthMeters=depth;
            return SaveDrawing();
        }

        bool SaveDrawing() => SetSingleViewDrawing(drawnView.id,blockDrawing,editedMass,out perspectiveStatus);

        Rect ReferenceGate(MapReferenceView view) =>
            FitReference(new Rect(0,0,editingCamera.aspect,1f),(float)view.width/view.height);

        void SetSingleViewShot(MapReferenceView view,SingleViewBlockEstimate geometry)
        {
            var gate=ReferenceGate(view);
            float fov=2f*Mathf.Atan(Mathf.Tan(geometry.verticalFov*Mathf.Deg2Rad*.5f)/gate.height)*Mathf.Rad2Deg;
            var pose=new Pose(perspectiveRoot.TransformPoint(geometry.cameraPosition),perspectiveRoot.rotation*geometry.cameraRotation);
            var center=new Vector3(geometry.position.x,blockDrawing.planeY+geometry.size.y*.5f,geometry.position.y);
            float focusDistance=Vector3.Dot(center-geometry.cameraPosition,geometry.cameraRotation*Vector3.forward);
            UseReferenceShot?.Invoke(pose,fov,Mathf.Max(.1f,focusDistance));
        }
    }
}
