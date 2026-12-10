using System;
using System.Collections.Generic;
using UnityEngine;

namespace CinematicDirector
{
    public sealed partial class MapWorkbench
    {
        readonly Transform blockRoot;
        readonly Dictionary<string,GameObject> liveBlocks=new Dictionary<string,GameObject>();
        Material massMaterial;
        string chosenBlock,placingBlock;
        string boxName="",frontViewId,sideViewId;
        string knownHeight="3",blockW="",blockH="",blockD="",blockAngle="";

        public bool TryReferenceBlockSize(string frontId,string sideId,string mark,float height,out Vector3 size,out string reason)
        {
            size=default;
            if(!Positive(height)){reason="输入同一构件从底到顶的实际高度（米）。";return false;}
            var front=Data.referenceViews.Find(v=>v.id==frontId && v.purpose=="正立面");
            var side=Data.referenceViews.Find(v=>v.id==sideId && v.purpose=="侧立面");
            if(front==null || side==null){reason="需要一张正立面和一张侧立面。";return false;}
            var f=front.marks.Find(m=>m.name==mark && m.hasBox);
            var s=side.marks.Find(m=>m.name==mark && m.hasBox);
            if(f==null || s==null){reason="在正、侧两张图框出同一构件，并使用同名标记。";return false;}
            Vector2 frontPixels=Vector2.Scale(f.opposite-f.uv,new Vector2(front.width,front.height));
            Vector2 sidePixels=Vector2.Scale(s.opposite-s.uv,new Vector2(side.width,side.height));
            size=new Vector3(height*Mathf.Abs(frontPixels.x/frontPixels.y),height,height*Mathf.Abs(sidePixels.x/sidePixels.y));
            if(!Positive(size.x) || !Positive(size.z)){reason="两个框都需有宽度和高度。";return false;}
            reason="";return true;
        }

        public MapReferenceBlock CreateReferenceBlock(string frontId,string sideId,string mark,float height,Vector2 position)
        {
            if(!TryReferenceBlockSize(frontId,sideId,mark,height,out var size,out _))return null;
            Remember();
            var block=new MapReferenceBlock{id=Guid.NewGuid().ToString("N"),name=mark,markName=mark,
                frontId=frontId,sideId=sideId,size=size,position=position};
            Data.referenceBlocks.Add(block);SelectBlock(block);BlocksChanged();
            return block;
        }

        public bool SetReferenceBlock(string id,Vector3 size,Vector2 position,float yaw)
        {
            var block=Data.referenceBlocks.Find(b=>b.id==id);
            if(block==null || !Positive(size.x) || !Positive(size.y) || !Positive(size.z))return false;
            Remember();block.size=size;block.position=position;block.yaw=yaw;
            SelectBlock(block);BlocksChanged();return true;
        }

        public bool RebuildReferenceBlock(string id,float height)
        {
            var block=Data.referenceBlocks.Find(b=>b.id==id);
            if(block!=null && !string.IsNullOrEmpty(block.sourceViewId))
                return ApplySingleViewBlock(block.sourceViewId,block.name,block.singleViewDrawing,id,out _)!=null;
            return block!=null && TryReferenceBlockSize(block.frontId,block.sideId,block.markName,height,out var size,out _)
                && SetReferenceBlock(id,size,block.position,block.yaw);
        }

        static bool Positive(float value)=>value>0f && !float.IsInfinity(value);

        void BlocksChanged(){SyncReferenceBlocks();Physics.SyncTransforms();walks.MapChanged();}

        void SyncReferenceBlocks()
        {
            foreach(var block in Data.referenceBlocks)
            {
                if(!liveBlocks.TryGetValue(block.id,out var obj))
                {
                    obj=GameObject.CreatePrimitive(PrimitiveType.Cube);
                    obj.transform.SetParent(blockRoot,false);
                    if(!massMaterial)
                    {
                        massMaterial=new Material(Shader.Find("Standard")){name="建筑白模",color=new Color(.77f,.76f,.72f)};
                        massMaterial.SetFloat("_Glossiness",.15f);
                    }
                    obj.GetComponent<Renderer>().sharedMaterial=massMaterial;
                    liveBlocks.Add(block.id,obj);
                }
                obj.name="白模 / "+block.name;
                var t=obj.transform;
                t.localScale=block.size;t.localRotation=Quaternion.Euler(0,block.yaw,0);
                if(!string.IsNullOrEmpty(block.sourceViewId))
                    t.localPosition=new Vector3(block.position.x,block.singleViewDrawing.planeY+block.size.y*.5f,block.position.y);
                else t.position=stage.World(block.position)+blockRoot.TransformVector(Vector3.up*block.size.y*.5f);
                SyncBlockArt(block,obj);
            }
            var gone=new List<string>();
            foreach(var p in liveBlocks)if(!Data.referenceBlocks.Exists(b=>b.id==p.Key))gone.Add(p.Key);
            foreach(var id in gone){liveBlocks[id].SetActive(false);UnityEngine.Object.Destroy(liveBlocks[id]);liveBlocks.Remove(id);blockModels.Remove(id);}
        }

        void DisposeReferenceBlocks()
        {
            foreach(var go in liveBlocks.Values)UnityEngine.Object.Destroy(go);
            liveBlocks.Clear();blockModels.Clear();
            if(massMaterial)UnityEngine.Object.Destroy(massMaterial);
        }

        void ResetBlockSelection()
        {
            placingBlock=null;
            var item=Data.referenceBlocks.Find(b=>b.id==chosenBlock);
            if(item==null && Data.referenceBlocks.Count>0)item=Data.referenceBlocks[0];
            if(item==null)chosenBlock=null;else SelectBlock(item);
        }

        void SelectBlock(MapReferenceBlock block)
        {
            chosenBlock=block.id;blockW=block.size.x.ToString("0.###");blockH=block.size.y.ToString("0.###");
            blockD=block.size.z.ToString("0.###");blockAngle=block.yaw.ToString("0.##");
        }

        bool HandleBlockPlacement(Rect rect,Camera cam)
        {
            var e=Event.current;
            if(e.type==EventType.KeyDown && e.keyCode==KeyCode.Escape){placingBlock=null;e.Use();return true;}
            if(e.type!=EventType.MouseDown || e.button!=0 || !rect.Contains(e.mousePosition))return false;
            var p=e.mousePosition;var uv=new Vector3((p.x-rect.x)/rect.width,1-(p.y-rect.y)/rect.height);
            if(!stage.Hit(cam.ViewportPointToRay(uv),out Vector2 world)){status="请点可见的地面或路面。";e.Use();return true;}
            if(placingBlock=="")
            {
                if(float.TryParse(knownHeight,out float h))CreateReferenceBlock(frontViewId,sideViewId,boxName,h,world);
            }
            else
            {
                var block=Data.referenceBlocks.Find(b=>b.id==placingBlock);
                if(block!=null)SetReferenceBlock(block.id,block.size,world,block.yaw);
            }
            placingBlock=null;status="白模已放置。";e.Use();return true;
        }

        void DrawReferenceMass()
        {
            GUILayout.Label("使用同一构件的正立面、侧立面。两张图中都从同一底面框到同一顶面，竖线须近似平行。透视图可留作造型参考。",WrapStyle());
            var fronts=Data.referenceViews.FindAll(v=>v.purpose=="正立面");
            var sides=Data.referenceViews.FindAll(v=>v.purpose=="侧立面");
            if(fronts.Count>0 && sides.Count>0)
            {
                frontViewId=ViewChoice("正立面",fronts,frontViewId);
                sideViewId=ViewChoice("侧立面",sides,sideViewId);
                var front=fronts.Find(v=>v.id==frontViewId);var side=sides.Find(v=>v.id==sideViewId);
                var common=front.marks.FindAll(m=>m.hasBox && side.marks.Exists(s=>s.hasBox && s.name==m.name));
                if(common.Count>0)
                {
                    var names=common.ConvertAll(m=>m.name).ToArray();
                    boxName=names[BoardChoices(Mathf.Max(0,Array.IndexOf(names,boxName)),names,3)];
                    GUILayout.BeginHorizontal();
                    DrawMeasuredView(front,boxName);DrawMeasuredView(side,boxName);
                    GUILayout.EndHorizontal();
                }
                else boxName="";
                GUILayout.BeginHorizontal();GUILayout.Label("实高（米）");knownHeight=BoardText(knownHeight);GUILayout.EndHorizontal();
                float.TryParse(knownHeight,out float h);
                if(TryReferenceBlockSize(frontViewId,sideViewId,boxName,h,out var size,out string why))
                {
                    GUILayout.Label($"宽 {size.x:0.##}  高 {size.y:0.##}  深 {size.z:0.##} 米");
                    if(GUILayout.Button("在场景点地生成白模"))placingBlock="";
                }
                else GUILayout.Label(why,WrapStyle());
            }
            if(placingBlock!=null && GUILayout.Button("等待点地 · 取消"))placingBlock=null;
            if(Data.referenceBlocks.Count==0)return;
            var blocks=Data.referenceBlocks;
            int current=blocks.FindIndex(b=>b.id==chosenBlock);
            var labels=blocks.ConvertAll(b=>b.name).ToArray();
            int selected=BoardChoices(Mathf.Max(0,current),labels,3);
            if(current!=selected)SelectBlock(blocks[selected]);
            var block=blocks[selected];
            blockW=MassField("宽（米）",blockW);blockH=MassField("高（米）",blockH);blockD=MassField("深（米）",blockD);
            blockAngle=MassField("朝向（度）",blockAngle);
            GUILayout.BeginHorizontal();
            if(GUILayout.Button("应用尺寸") && float.TryParse(blockW,out float w) && float.TryParse(blockH,out float bh)
                && float.TryParse(blockD,out float d) && float.TryParse(blockAngle,out float yaw))
                SetReferenceBlock(block.id,new Vector3(w,bh,d),block.position,yaw);
            if(GUILayout.Button("挪到此处"))placingBlock=block.id;
            GUILayout.EndHorizontal();
            GUILayout.BeginHorizontal();
            if(GUILayout.Button("按参考重算"))
            {
                if(!string.IsNullOrEmpty(block.sourceViewId))
                    status=ApplySingleViewBlock(block.sourceViewId,block.name,block.singleViewDrawing,block.id,out string why)!=null?"已按原图标尺与底角更新。":why;
                else if(float.TryParse(knownHeight,out float realH))
                    status=RebuildReferenceBlock(block.id,realH)?"已按原来两张立面和同名框更新。":"请先恢复源图、同名构件框与有效实高。";
            }
            if(GUILayout.Button("移除白模"))
            {
                var view=Data.referenceViews.Find(v=>v.singleViewBlockId==block.id);
                if(view!=null){RememberBlockAndView();view.singleViewBlockId=null;}else Remember();
                blocks.Remove(block);placingBlock=null;BlocksChanged();
            }
            GUILayout.EndHorizontal();
            if (blocks.Contains(block)) DrawBlockArt(block);
        }

        void DrawMeasuredView(MapReferenceView source,string markName)
        {
            Rect frame=GUILayoutUtility.GetRect(32,76,GUILayout.ExpandWidth(true));
            if(Event.current.type!=EventType.Repaint)return;
            float scale=Mathf.Min(frame.width/source.width,frame.height/source.height);
            var image=new Rect(frame.center.x-source.width*scale*.5f,frame.center.y-source.height*scale*.5f,source.width*scale,source.height*scale);
            GUI.DrawTexture(image,ReferenceThumb(source));
            var mark=source.marks.Find(m=>m.name==markName && m.hasBox);
            float x=image.x+image.width*Mathf.Min(mark.uv.x,mark.opposite.x),y=image.y+image.height*(1-Mathf.Max(mark.uv.y,mark.opposite.y));
            float w=image.width*Mathf.Abs(mark.uv.x-mark.opposite.x),h=image.height*Mathf.Abs(mark.uv.y-mark.opposite.y);
            Fill(new Rect(x,y,w,2),Accent);Fill(new Rect(x,y+h-2,w,2),Accent);
            Fill(new Rect(x,y,2,h),Accent);Fill(new Rect(x+w-2,y,2,h),Accent);
        }

        static string MassField(string label,string text)
        {GUILayout.BeginHorizontal();GUILayout.Label(label,GUILayout.Width(88));text=BoardText(text);GUILayout.EndHorizontal();return text;}

        static string ViewChoice(string label,List<MapReferenceView> views,string id)
        {
            GUILayout.Label(label);
            var names=views.ConvertAll(v=>v.name).ToArray();
            int i=BoardChoices(Mathf.Max(0,views.FindIndex(v=>v.id==id)),names,3);
            return views[i].id;
        }
    }
}
