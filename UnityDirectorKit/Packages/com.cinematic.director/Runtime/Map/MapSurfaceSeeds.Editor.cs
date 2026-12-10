using System;
using System.Collections.Generic;
using UnityEngine;

namespace CinematicDirector
{
    internal sealed partial class MapSurfaceSeeds
    {
        List<MapCellMark> draft;
        Texture2D overlay;
        bool erase;
        int classIndex;
        int[] proposed;

        void EndDraft()
        {
            draft=null;proposed=null;
            if(overlay)UnityEngine.Object.Destroy(overlay);
            overlay=null;
        }

        void PreviewDraft()
        {
            proposed=Grow(draft);
            if(proposed==null)return;
            if(!overlay)overlay=new Texture2D(N,N,TextureFormat.RGBA32,false){filterMode=FilterMode.Point,wrapMode=TextureWrapMode.Clamp};
            overlay.SetPixels32(Array.ConvertAll(proposed,i=>MapLayout.Ink[i]));overlay.Apply();
        }

        public bool Draw(Texture2D source,Action<MapCellMark[]> apply)
        {
            if(draft==null)
            {
                if(!GUILayout.Button(Active?$"编辑地表示例 · {accepted.Length} 点":"点图定义地表"))return false;
                draft=new List<MapCellMark>(accepted);erase=false;PreviewDraft();
            }
            GUILayout.Label("先选地表，再点原图。每块独立区域可各点一次。预览颜色表示将生成的地表。");
            classIndex=GUILayout.SelectionGrid(classIndex,MapLayout.PaintNames,4);
            erase=GUILayout.Toggle(erase,"擦除附近的示例点");
            var frame=GUILayoutUtility.GetRect(16,184,GUILayout.ExpandWidth(true));
            float scale=Mathf.Min(frame.width/source.width,frame.height/source.height);
            var image=new Rect(frame.center.x-source.width*scale*.5f,frame.center.y-source.height*scale*.5f,source.width*scale,source.height*scale);
            GUI.DrawTexture(image,source);
            if(proposed!=null)
            {
                Color before=GUI.color;GUI.color=new Color(1,1,1,.48f);GUI.DrawTexture(image,overlay);GUI.color=before;
            }
            foreach(var seed in draft)
            {
                var p=Point(seed.cell);GUI.DrawTexture(new Rect(p.x-4,p.y-4,8,8),Texture2D.whiteTexture);
                Color before=GUI.color;GUI.color=MapLayout.Ink[(int)seed.surface];
                GUI.DrawTexture(new Rect(p.x-2,p.y-2,4,4),Texture2D.whiteTexture);GUI.color=before;
            }
            Vector2 Point(int cell)=>new Vector2(image.x+(cell%N+.5f)*image.width/N,image.yMax-(cell/N+.5f)*image.height/N);
            var e=Event.current;
            if(e.type==EventType.MouseDown && e.button==0 && image.Contains(e.mousePosition))
            {
                if(erase)
                {
                    int hit=-1;float best=12f*12f;
                    for(int i=0;i<draft.Count;i++)
                    {float d=(Point(draft[i].cell)-e.mousePosition).sqrMagnitude;if(d<best){best=d;hit=i;}}
                    if(hit>=0)draft.RemoveAt(hit);
                }
                else
                {
                    var uv=new Vector2((e.mousePosition.x-image.x)/image.width,(image.yMax-e.mousePosition.y)/image.height);
                    var seed=MapCellMark.At(uv,MapLayout.PaintSurfaces[classIndex]);
                    draft.RemoveAll(p=>p.cell==seed.cell);draft.Add(seed);
                }
                PreviewDraft();e.Use();
            }
            GUILayout.Label(proposed==null?"至少标出两种地表。":$"已标 {draft.Count} 点 · 局部标注仍优先。");
            GUILayout.BeginHorizontal();
            bool enabled=GUI.enabled;GUI.enabled=enabled && proposed!=null;
            if(GUILayout.Button("应用到地形")){var next=draft.ToArray();EndDraft();apply(next);}
            GUI.enabled=enabled;
            if(GUILayout.Button("取消"))EndDraft();
            GUILayout.EndHorizontal();
            if(Active && GUILayout.Button("恢复原色板分区")){EndDraft();apply(Array.Empty<MapCellMark>());}
            return true;
        }
    }
}
