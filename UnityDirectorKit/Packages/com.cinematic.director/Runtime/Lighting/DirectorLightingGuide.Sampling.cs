using UnityEngine;

namespace CinematicDirector
{
    internal sealed partial class DirectorLightingGuide
    {
        bool samplingOpen;
        int sampleTarget,dragControl;
        Vector2 startUv,endUv;
        string sampleView;

        void DrawSamplingTools(MapWorkbench map,MapReferenceView view)
        {
            samplingOpen=GUILayout.Toggle(samplingOpen,"在原画上取色",GUI.skin.button);
            if(!samplingOpen){sampleTarget=0;return;}
            DrawRole(1,"主光",view.keyColorRegion);
            DrawRole(2,"补光",view.fillColorRegion);
            if(sampleTarget!=0)
                GUILayout.Label("在大图上拖框，或点一下取小片颜色。灯从哪侧照可以另选。");

            void DrawRole(int role,string title,Rect saved)
            {
                GUILayout.BeginHorizontal();
                bool picking=sampleTarget==role && sampleView==view.id;
                string label=picking?"取消取色":(saved.width>0?"重选":"框选")+title+"色";
                if(GUILayout.Button(label))
                {
                    sampleView=view.id;sampleTarget=picking?0:role;
                    dragControl=0;
                    Invalidate();
                }
                if(saved.width>0 && GUILayout.Button("用全图",GUILayout.Width(84)))
                {
                    map.SetReferenceLightRegion(view.id,role==1,Rect.zero);
                    sampleTarget=0;
                    Invalidate();
                }
                GUILayout.EndHorizontal();
            }
        }

        internal bool DrawSamplingViewport(Rect frame,MapWorkbench map)
        {
            var view=map.SelectedReferenceView;
            if(!open || view==null)return false;
            if(!useReference || sampleTarget==0 || view.id!=sampleView)
            {
                if(compareReference) map.DrawReferenceSplit(frame,view);
                return false;
            }
            Rect area=MapWorkbench.FitReference(frame,(float)view.width/view.height);
            int control=GUIUtility.GetControlID(0xB813,FocusType.Passive);
            var e=Event.current;

            Vector2 UV(Vector2 mouse)=>new Vector2(Mathf.Clamp01((mouse.x-area.x)/area.width),
                Mathf.Clamp01((area.yMax-mouse.y)/area.height));
            Rect Region()=>Rect.MinMaxRect(Mathf.Min(startUv.x,endUv.x),Mathf.Min(startUv.y,endUv.y),
                Mathf.Max(startUv.x,endUv.x),Mathf.Max(startUv.y,endUv.y));

            switch(e.GetTypeForControl(control))
            {
                case EventType.Repaint:
                    GUI.DrawTexture(frame,Texture2D.blackTexture);
                    GUI.DrawTexture(area,map.GetReferenceTexture(view.id));
                    Outline(view.keyColorRegion,new Color(1,.76f,.15f));
                    Outline(view.fillColorRegion,Color.cyan);
                    if(dragControl==control)Outline(Region(),Color.white);
                    break;
                case EventType.MouseDown:
                    if(e.button!=0 || !area.Contains(e.mousePosition))break;
                    startUv=endUv=UV(e.mousePosition);
                    GUIUtility.hotControl=dragControl=control;
                    e.Use();
                    break;
                case EventType.MouseDrag:
                    if(dragControl!=control)break;
                    endUv=UV(e.mousePosition);e.Use();
                    break;
                case EventType.MouseUp:
                    if(dragControl!=control || e.button!=0)break;
                    endUv=UV(e.mousePosition);
                    var region=Region();
                    if(region.width*area.width<2 || region.height*area.height<2)
                    {
                        // 点选采用光标旁约 7 个显示像素的颜色，图像边缘处截到有效画幅。
                        var radius=new Vector2(3.5f/area.width,3.5f/area.height);
                        region=Rect.MinMaxRect(Mathf.Max(0,endUv.x-radius.x),Mathf.Max(0,endUv.y-radius.y),
                            Mathf.Min(1,endUv.x+radius.x),Mathf.Min(1,endUv.y+radius.y));
                    }
                    map.SetReferenceLightRegion(view.id,sampleTarget==1,region);
                    sampleTarget=0;GUIUtility.hotControl=dragControl=0;
                    Invalidate();e.Use();
                    break;
            }
            return true;

            void Outline(Rect region,Color color)
            {
                if(region.width<=0)return;
                var box=new Rect(area.x+region.xMin*area.width,area.yMax-region.yMax*area.height,
                    region.width*area.width,region.height*area.height);
                var prior=GUI.color;GUI.color=color;
                GUI.DrawTexture(new Rect(box.x,box.y,box.width,2),Texture2D.whiteTexture);
                GUI.DrawTexture(new Rect(box.x,box.yMax-2,box.width,2),Texture2D.whiteTexture);
                GUI.DrawTexture(new Rect(box.x,box.y,2,box.height),Texture2D.whiteTexture);
                GUI.DrawTexture(new Rect(box.xMax-2,box.y,2,box.height),Texture2D.whiteTexture);
                GUI.color=prior;
            }
        }
    }
}
