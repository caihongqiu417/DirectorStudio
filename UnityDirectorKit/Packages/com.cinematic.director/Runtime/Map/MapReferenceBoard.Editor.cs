using System;
using System.IO;
using UnityEngine;

namespace CinematicDirector
{
    public sealed partial class MapWorkbench
    {
        static readonly string[] Purposes={"透视","正立面","侧立面","气氛","俯视","细节"};
        bool boardOpen=true,showMass,pendingMark;
        int markTool,markControl;
        string viewTitle="",markName="";
        Vector2 markStart,markEnd;
        string[] sharedMarks=Array.Empty<string>();

        void DrawReferenceBoard()
        {
            boardOpen=GUILayout.Toggle(boardOpen,$"多视图参考板 · {Data.referenceViews.Count} 张",GUI.skin.button);
            if(!boardOpen)return;
            if(GUILayout.Button("添加参考图…"))PickBoardFiles(false);
#if !UNITY_STANDALONE_WIN && !UNITY_EDITOR_WIN
            path=GUILayout.TextField(path);
#endif
            if(Data.referenceViews.Count>0)
            {
                DrawReferenceThumbnails();
                var view=SelectedReferenceView;
                if(view!=null)
                {
                    if(view.purpose=="透视" || view.purpose=="气氛")
                    {
                        bool drawing=imageTool==SingleViewMode;
                        if(GUILayout.Toggle(drawing,"从这张图搭白模",GUI.skin.button)!=drawing)
                        {
                            imageTool=drawing?0:SingleViewMode;
                            if(!drawing) OpenSingleView(view);
                        }
                        if(imageTool==SingleViewMode)
                        {
                            DrawSingleViewEditor(view);
                            return;
                        }
                    }
                    GUILayout.BeginHorizontal();
                    viewTitle=BoardText(viewTitle);
                    if(GUILayout.Button("命名",GUILayout.Width(54)) && viewTitle!=view.name)UpdateReferenceView(view.id,viewTitle,view.purpose);
                    GUILayout.EndHorizontal();
                    int old=Array.IndexOf(Purposes,view.purpose);
                    int choice=GUILayout.SelectionGrid(old,Purposes,3);
                    if(choice>=0 && choice!=old)UpdateReferenceView(view.id,view.name,Purposes[choice]);
                    var texture=GetReferenceTexture(view.id);
                    Rect frame=GUILayoutUtility.GetRect(60,175,GUILayout.ExpandWidth(true));
                    float factor=Mathf.Min(frame.width/texture.width,frame.height/texture.height);
                    var area=new Rect(frame.center.x-texture.width*factor*.5f,frame.center.y-texture.height*factor*.5f,texture.width*factor,texture.height*factor);
                    GUI.DrawTexture(area,texture);DrawViewMarks(area,view);
                    GUILayout.BeginHorizontal();
                    if(GUILayout.Button("更换这张图…"))PickBoardFiles(true);
                    if(GUILayout.Button("移除这张图"))RemoveReferenceView(view.id);
                    GUILayout.EndHorizontal();
                    if(SelectedReferenceView==view)
                    {
                        DrawPerspectiveEditor(view);
                        GUILayout.BeginHorizontal();GUILayout.Label("地标名称",GUILayout.Width(72));markName=BoardText(markName);GUILayout.EndHorizontal();
                        if(GUILayout.Button("选已有地标名"))
                        {
                            var common=new System.Collections.Generic.List<string>();
                            foreach(var v in Data.referenceViews)foreach(var m in v.marks)if(!common.Contains(m.name))common.Add(m.name);
                            sharedMarks=common.ToArray();
                            if(sharedMarks.Length==0)status="还没有地标。先输入名称，再到图上标记。";
                        }
                        if(sharedMarks.Length>0)
                        {
                            int pick=BoardChoices(-1,sharedMarks,3);
                            if(pick>=0){markName=sharedMarks[pick];sharedMarks=Array.Empty<string>();}
                        }
                        GUILayout.BeginHorizontal();
                        if(GUILayout.Button(markTool==1?"等待点图":"在图上标点"))StartMark(1);
                        if(GUILayout.Button(markTool==2?"等待拖框":"框出构件"))StartMark(2);
                        if(markTool!=0 && GUILayout.Button("取消")){markTool=0;pendingMark=false;}
                        GUILayout.EndHorizontal();
                        if(view.marks.Count>0)
                        {
                            foreach(var m in view.marks)
                            {
                                GUILayout.BeginHorizontal();GUILayout.Label(m.name+(m.hasBox?" · 构件框":" · 地标"));
                                if(GUILayout.Button("移除",GUILayout.Width(50)))
                                {RememberReferences();view.marks.Remove(m);GUILayout.EndHorizontal();break;}
                                GUILayout.EndHorizontal();
                            }
                        }
                    }
                }
            }
            showMass=GUILayout.Toggle(showMass,"从正、侧立面搭建白模",GUI.skin.button);
            if(showMass)DrawReferenceMass();
        }

        // Area 和外层滚动视图决定列宽。长文件名仅在文本框中横向移动光标，不参与面板最小宽度计算。
        static Rect BoardRow(float height)
        {
            return GUILayoutUtility.GetRect(1f,10000f,height,height,GUILayout.ExpandWidth(true));
        }

        static string BoardText(string value)
        {
            return GUI.TextField(BoardRow(Mathf.Max(28,GUI.skin.textField.lineHeight+10)),value);
        }

        static int BoardChoices(int selected,string[] names,int columns)
        {
            columns=Mathf.Min(columns,names.Length);
            float height=Mathf.Ceil((float)names.Length/columns)*30;
            var labels=new GUIContent[names.Length];
            for(int i=0;i<names.Length;i++)labels[i]=new GUIContent(names[i],names[i]);
            return GUI.SelectionGrid(BoardRow(height),selected,labels,columns);
        }

        void DrawReferenceThumbnails()
        {
            const int columns=4;
            var items=Data.referenceViews;
            for(int first=0;first<items.Count;first+=columns)
            {
                var row=BoardRow(52);
                float step=row.width/columns;
                for(int j=0;j<columns && first+j<items.Count;j++)
                {
                    var item=items[first+j];
                    Rect r=new Rect(row.x+j*step,row.y+1,Mathf.Max(1,step-4),row.height-3);
                    Fill(r,item.id==selectedViewId?Accent:new Color(.26f,.29f,.32f));
                    var inner=new Rect(r.x+2,r.y+2,r.width-4,r.height-4);
                    GUI.DrawTexture(inner,ReferenceThumb(item),ScaleMode.ScaleToFit);
                    if(GUI.Button(r,new GUIContent("",item.name+" · "+item.purpose),GUIStyle.none))SelectReferenceView(item.id);
                }
            }
        }

        void StartMark(int tool)
        {
            if(string.IsNullOrWhiteSpace(markName)){status="先写地标名称，例如「入口」。";return;}
            markTool=tool;pendingMark=false;
            status=tool==1?"点击图中对应地点。":"在图中从构件的一角拖到对角。";
        }

        void PickBoardFiles(bool replace)
        {
#if UNITY_STANDALONE_WIN || UNITY_EDITOR_WIN
            string[] files=replace?MapImagePicker.Select(false,"更换参考图"):MapImagePicker.Select(true,"添加一张或多张参考图");
#else
            string[] files=new[]{path.Trim().Trim('"')};
#endif
            foreach(var file in files)
            {
                try
                {
                    byte[] bytes=File.ReadAllBytes(file);
                    if(replace)ReplaceReferenceView(selectedViewId,bytes);
                    else AddReferenceView(bytes,Path.GetFileNameWithoutExtension(file));
                    status=replace?"已更换图片，请在新图上重新标注。":"参考图已加入工程。";
                }
                catch(Exception e){status=Path.GetFileName(file)+" 读取失败："+e.Message;break;}
            }
        }

        void DrawViewMarks(Rect area,MapReferenceView view)
        {
            int id=GUIUtility.GetControlID(0x643AF,FocusType.Passive);
            var ev=Event.current;var type=ev.GetTypeForControl(id);
            Vector2 Uv(Vector2 p)=>new Vector2(Mathf.Clamp01((p.x-area.x)/area.width),1-Mathf.Clamp01((p.y-area.y)/area.height));
            Vector2 Screen(Vector2 p)=>new Vector2(area.x+area.width*p.x,area.y+area.height*(1-p.y));
            void Box(Vector2 first,Vector2 second)
            {
                var a=Screen(first);var b=Screen(second);
                Rect r=Rect.MinMaxRect(Mathf.Min(a.x,b.x),Mathf.Min(a.y,b.y),Mathf.Max(a.x,b.x),Mathf.Max(a.y,b.y));
                Fill(new Rect(r.x,r.y,r.width,2),Accent);Fill(new Rect(r.x,r.yMax-2,r.width,2),Accent);
                Fill(new Rect(r.x,r.y,2,r.height),Accent);Fill(new Rect(r.xMax-2,r.y,2,r.height),Accent);
            }
            if(type==EventType.Repaint)
            {
                foreach(var mark in view.marks)
                {
                    Vector2 p=Screen(mark.uv);
                    if(mark.hasBox)Box(mark.uv,mark.opposite);else Fill(new Rect(p.x-3,p.y-3,6,6),Accent);
                    var label=new Rect(Mathf.Clamp(p.x,area.x,Mathf.Max(area.x,area.xMax-85)),Mathf.Clamp(p.y-20,area.y,Mathf.Max(area.y,area.yMax-20)),85,20);
                    GUI.Label(label,mark.name);
                }
                if(pendingMark)Box(markStart,markEnd);
            }
            if(markTool==0)return;
            if(type==EventType.MouseDown && ev.button==0 && area.Contains(ev.mousePosition))
            {
                if(markTool==1){MarkReference(view.id,markName,Uv(ev.mousePosition));markTool=0;}
                else{pendingMark=true;markStart=markEnd=Uv(ev.mousePosition);markControl=id;GUIUtility.hotControl=id;}
                ev.Use();
            }
            else if(type==EventType.MouseDrag && pendingMark && markControl==id)
            {markEnd=Uv(ev.mousePosition);ev.Use();}
            else if(type==EventType.MouseUp && pendingMark && markControl==id)
            {
                if(MarkReference(view.id,markName,markStart,Uv(ev.mousePosition)))markTool=0;
                pendingMark=false;markControl=0;GUIUtility.hotControl=0;ev.Use();
            }
        }
    }
}
