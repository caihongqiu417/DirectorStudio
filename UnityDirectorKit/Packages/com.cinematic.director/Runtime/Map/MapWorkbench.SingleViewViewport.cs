using UnityEngine;

namespace CinematicDirector
{
    public sealed partial class MapWorkbench
    {
        void DrawSingleViewViewport(Rect frame,MapReferenceView view)
        {
            if(drawnView!=view)OpenSingleView(view);
            if(stageOnly)return;
            Rect area=FitReference(frame,(float)view.width/view.height);
            var e=Event.current;
            if(e.type==EventType.Repaint)Fill(frame,Color.black);
            GUI.BeginGroup(area);
            Rect canvas=new Rect(0,0,area.width,area.height);
            Vector2 Pixel(Vector2 uv)=>new Vector2(uv.x*canvas.width,(1f-uv.y)*canvas.height);
            Vector2 Uv(Vector2 pixel)=>new Vector2(Mathf.Clamp01(pixel.x/canvas.width),1f-Mathf.Clamp01(pixel.y/canvas.height));
            if(e.type==EventType.Repaint)
            {
                GUI.DrawTexture(canvas,GetReferenceTexture(view.id));
                if(TrySingleViewBlock(view.id,blockDrawing,out var estimate,out _))
                    DrawSingleViewBox(view,estimate,Pixel);
                DrawSingleViewHandles(Pixel,canvas);
            }

            int control=GUIUtility.GetControlID(0x5376a,FocusType.Passive);
            switch(e.GetTypeForControl(control))
            {
                case EventType.MouseDown when e.button==0 && canvas.Contains(e.mousePosition):
                    int handle=NextPoint();
                    if(handle<0)
                    {
                        float nearest=15f*15f;
                        for(int i=0;i<8;i++)
                        {
                            if((blockDrawing.marked&(1<<i))==0 || (i==6 && blockDrawing.manualDepth))continue;
                            float distance=(Pixel(blockDrawing.points[i])-e.mousePosition).sqrMagnitude;
                            if(distance>=nearest)continue;
                            handle=i;nearest=distance;
                        }
                    }
                    if(handle>=0)
                    {
                        startPair=(handle==0 || handle==2) && (blockDrawing.marked&(1<<handle))==0;
                        pressedAt=e.mousePosition;
                        heldHandle=handle;
                        blockDrawing.points[handle]=Uv(pressedAt);
                        blockDrawing.marked|=1<<handle;
                        GUIUtility.hotControl=control;
                        e.Use();
                    }
                    break;
                case EventType.MouseDrag:
                case EventType.MouseUp:
                    if(GUIUtility.hotControl!=control || heldHandle<0)break;
                    bool pair=startPair && (e.mousePosition-pressedAt).sqrMagnitude>25f;
                    int target=pair?heldHandle+1:heldHandle;
                    if(pair)blockDrawing.points[heldHandle]=Uv(pressedAt);
                    if(!pair && startPair)blockDrawing.marked &= ~(1<<(heldHandle+1));
                    blockDrawing.points[target]=Uv(e.mousePosition);
                    blockDrawing.marked|=1<<target;
                    if(e.type==EventType.MouseUp)
                    {
                        SaveDrawing();
                        heldHandle=nextHandle=-1;
                        GUIUtility.hotControl=0;
                    }
                    e.Use();
                    break;
            }
            GUI.EndGroup();
        }

        void DrawSingleViewHandles(System.Func<Vector2,Vector2> pixel,Rect canvas)
        {
            var horizon=new Color(.32f,.86f,1f);
            var ruler=new Color(1f,.68f,.24f);
            void Edge(int a,int b,Color tint)
            {
                if((blockDrawing.marked&(1<<a))!=0 && (blockDrawing.marked&(1<<b))!=0)
                    Stroke(new[]{blockDrawing.points[a],blockDrawing.points[b]},pixel,tint,false);
            }
            Edge(0,1,horizon);Edge(2,3,ruler);
            Edge(4,5,Color.white);Edge(4,7,Color.white);
            if(!blockDrawing.manualDepth)Edge(4,6,Color.white);
            for(int i=0;i<8;i++)
            {
                if((blockDrawing.marked&(1<<i))==0 || (i==6 && blockDrawing.manualDepth))continue;
                Vector2 p=pixel(blockDrawing.points[i]);
                Color color=i<2?horizon:i<4?ruler:Color.white;
                Fill(new Rect(p.x-5,p.y-5,10,10),Color.black);
                Fill(new Rect(p.x-3,p.y-3,6,6),color);
                if(i==1 || i==3 || i>=4)
                {
                    string label=i==1?"地平线":i==3?$"{blockDrawing.rulerMeters:0.##} 米":PointNames[i];
                    float width=GUI.skin.label.CalcSize(new GUIContent(label)).x+3;
                    float x=p.x+7+width<=canvas.width?p.x+7:p.x-width-7;
                    GUI.Label(new Rect(Mathf.Max(0,x),Mathf.Clamp(p.y-22,0,canvas.height-25),width,25),label);
                }
            }
        }

        void DrawSingleViewBox(MapReferenceView view,SingleViewBlockEstimate estimate,System.Func<Vector2,Vector2> pixel)
        {
            Quaternion toCamera=Quaternion.Inverse(estimate.cameraRotation);
            Quaternion rotation=Quaternion.Euler(0,estimate.yaw,0);
            Vector3 center=new Vector3(estimate.position.x,blockDrawing.planeY+estimate.size.y*.5f,estimate.position.y);
            var corners=new Vector2[8];
            for(int i=0;i<8;i++)
            {
                var signs=new Vector3((i&1)==0?-1:1,(i&2)==0?-1:1,(i&4)==0?-1:1);
                Vector3 world=center+rotation*Vector3.Scale(signs,estimate.size*.5f);
                Vector3 eye=toCamera*(world-estimate.cameraPosition);
                if(eye.z<=0)return;
                corners[i]=new Vector2(.5f+estimate.focalPixels*eye.x/(eye.z*view.width),
                                       .5f+estimate.focalPixels*eye.y/(eye.z*view.height));
            }
            Color wire=new Color(.44f,1f,.60f);
            for(int i=0;i<8;i++)for(int axis=1;axis<=4;axis*=2)
            {
                if((i&axis)!=0)continue;
                Vector2 a=corners[i],delta=corners[i|axis]-a;
                float enter=0,leave=1;
                // 投到画框外的后角仍然有效。仅画经过原图的那段边。
                if(ClipAxis(a.x,delta.x,ref enter,ref leave) && ClipAxis(a.y,delta.y,ref enter,ref leave))
                    StrokeSegment(pixel(a+enter*delta),pixel(a+leave*delta),wire);
            }
        }

        static bool ClipAxis(float origin,float step,ref float enter,ref float leave)
        {
            if(step==0f)return origin>=0f && origin<=1f;
            float first=-origin/step,last=(1f-origin)/step;
            enter=Mathf.Max(enter,Mathf.Min(first,last));
            leave=Mathf.Min(leave,Mathf.Max(first,last));
            return enter<=leave;
        }
    }
}
