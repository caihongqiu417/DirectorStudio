using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using UnityEngine;

public sealed partial class DirectorWorkbench
{
    bool m_BoardOpen,m_BoardMap;
    string m_BoardId="",m_BoardActor="",m_BoardImageKey="",m_BoardNote="",m_BoardHeight="";
    Vector2 m_BoardListScroll,m_BoardControlScroll;
    float m_BoardListH=500,m_BoardControlH=520;
    Texture2D m_BoardImage;
    GUIStyle m_BoardWrap;
    void ClearBoardImage(){if(m_BoardImage)Destroy(m_BoardImage);m_BoardImage=null;m_BoardImageKey="";}
    void OpenBoards()
    {
        if(m_App.Playing)m_App.TogglePlay();
        m_BoardOpen=true;
        SelectBoard(P.boards.Find(b=>b.id==m_BoardId)??(P.boards.Count>0?P.boards[0]:null));
        if(P.actors.Find(a=>a.id==m_BoardActor)==null)m_BoardActor=Actor?.id??(P.actors.Count>0?P.actors[0].id:"");
    }
    void SelectBoard(ConceptBoard b)
    {
        m_BoardId=b?.id??"";m_BoardHeight=b==null?"":b.groundY.ToString("G6",CI);
        m_BoardNote="";m_BoardControlScroll=Vector2.zero;
    }
    void BoardWindow()
    {
        if(Event.current.type==EventType.KeyDown&&Event.current.keyCode==KeyCode.Escape){m_BoardOpen=false;Event.current.Use();return;}
        m_BoardWrap=m_BoardWrap??new GUIStyle(m_Skin.Detail){wordWrap=true};
        var all=new Rect(0,0,m_Width,m_Height);Fill(all,DirectorWorkbenchSkin.Background);
        Text(new Rect(18,6,280,40),"分镜图 · 脚点走位",m_Skin.ProjectTitle);
        if(B(new Rect(m_Width-125,10,110,30),"返回片场"))m_BoardOpen=false;
        if(B(new Rect(m_Width-189,10,56,30),"重做")){m_App.Redo();SelectBoard(P.boards.Find(b=>b.id==m_BoardId));}
        if(B(new Rect(m_Width-251,10,56,30),"撤销")){m_App.Undo();SelectBoard(P.boards.Find(b=>b.id==m_BoardId));}
        var bar=new Rect(282,10,250,30);
        if(B(Part(bar,0,2),"原图标脚点",!m_BoardMap))m_BoardMap=false;
        if(B(Part(bar,1,2),"地面预览",m_BoardMap))m_BoardMap=true;
        Text(new Rect(bar.xMax+12,9,Mathf.Max(0,m_Width-bar.xMax-275),32),m_App.Status,m_Skin.Detail);
        float left=Mathf.Clamp(m_Width*.17f,179,237),right=Mathf.Clamp(m_Width*.23f,245,325);
        var a=new Rect(0,53,left,m_Height-53);var z=new Rect(m_Width-right,53,right,m_Height-53);
        Surface(a);Surface(z);
        var list=StartScroll(new Rect(8,a.y+7,left-16,a.height-14),ref m_BoardListScroll,m_BoardListH);
        Section(list,"分镜图  "+P.boards.Count);
        if(B(list.Row(), "＋ 导入 PNG",false,true))m_App.PickBoard(id=>{SelectBoard(P.boards.Find(b=>b.id==id));m_BoardMap=false;});
        foreach(var item in P.boards.ToArray())if(B(list.Row(29,3),item.name+"  ·  "+item.frame+" f",item.id==m_BoardId))SelectBoard(item);
        Section(list,"演员  "+P.actors.Count);
        foreach(var cast in P.actors.ToArray())if(B(list.Row(29,3),cast.name,cast.id==m_BoardActor))m_BoardActor=cast.id;
        if(P.actors.Count==0)Text(list.Row(60),"返回片场添加演员，即可在图中标记脚点。",m_BoardWrap);
        m_BoardListH=list.Y+10;GUI.EndScrollView();
        var board=P.boards.Find(b=>b.id==m_BoardId);
        var center=new Rect(left+13,69,m_Width-left-right-26,m_Height-125);
        if(board!=null){
            if(m_BoardMap)DrawBoardPlan(center,board);else DrawBoardPhoto(center,board);
            Text(new Rect(center.x,center.yMax+6,center.width,42),m_BoardMap?"顶视图　·　灰色为原走位，绿色为待写入脚点，金色为拍摄机位。":"整张 PNG 按比例放入绑定片门。选择左侧演员，点击图中脚底；再次点击可调整。",m_BoardWrap);
        }else Text(center,"导入当前帧的概念图或分镜，再为演员标记脚点。",m_Skin.Center);
        var controls=StartScroll(new Rect(z.x+9,z.y+7,z.width-18,z.height-14),ref m_BoardControlScroll,m_BoardControlH);
        if(board!=null)BoardControls(controls,board);
        else{Section(controls,"绑定机位");Text(controls.Row(100),"先在片场选好镜头与帧，再导入图像。单张图的尺度由机位、焦距与地面高度共同确定。",m_BoardWrap);}
        m_BoardControlH=controls.Y+10;GUI.EndScrollView();
    }
    void DrawBoardPhoto(Rect area,ConceptBoard b)
    {
        if(m_BoardImageKey!=b.image){
            ClearBoardImage();m_BoardImageKey=b.image;
            try{
                m_BoardImage=new Texture2D(2,2,TextureFormat.RGBA32,false);
                if(!ImageConversion.LoadImage(m_BoardImage,File.ReadAllBytes(LookReferences.Resolve(b.image,m_App.ProjectPath)),true))
                    throw new InvalidDataException("PNG 无法解码。");
            }catch(Exception e){if(m_BoardImage)Destroy(m_BoardImage);m_BoardImage=null;m_BoardNote=e.Message;}
        }
        var gate=ConceptBoard.Fit(area,(float)b.canvasWidth/b.canvasHeight);
        var image=ConceptBoard.Fit(gate,(float)b.imageWidth/b.imageHeight);
        Fill(gate,Color.black);
        if(!m_BoardImage){Text(image,m_BoardNote,m_Skin.Center);return;}
        if(Event.current.type==EventType.Repaint)GUI.DrawTexture(image,m_BoardImage,ScaleMode.StretchToFill);
        foreach(var f in b.feet){
            var actor=P.actors.Find(a=>a.id==f.actor);string label=actor?.name??f.actorName;
            Color color=b.GroundPoint(f.uv,out _)&&actor!=null?DirectorWorkbenchSkin.Accent:DirectorWorkbenchSkin.Gold;
            MarkFoot(image,new Vector2(image.x+f.uv.x*image.width,image.y+f.uv.y*image.height),label,color);
        }
        if(Event.current.type==EventType.MouseDown&&Event.current.button==0&&image.Contains(Event.current.mousePosition)){
            var pos=Event.current.mousePosition;var actor=P.actors.Find(a=>a.id==m_BoardActor);
            if(actor!=null){m_App.SetBoardFoot(b,actor,new Vector2((pos.x-image.x)/image.width,(pos.y-image.y)/image.height));m_BoardNote="";}
            else m_BoardNote="请先在左栏选择演员。";
            Event.current.Use();
        }
    }
    void MarkFoot(Rect field,Vector2 point,string name,Color tint)
    {
        Fill(new Rect(point.x-8,point.y-1,16,2),tint);Fill(new Rect(point.x-1,point.y-8,2,16),tint);
        float width=Mathf.Clamp(m_Skin.Small.CalcSize(new GUIContent(name)).x+14,28,field.width);
        var label=new Rect(Mathf.Clamp(point.x+5,field.x,field.xMax-width),Mathf.Clamp(point.y-22,field.y,field.yMax-19),width,19);
        Fill(label,DirectorWorkbenchSkin.Background);Text(label,name,m_Skin.Center);
    }
    void DrawBoardPlan(Rect area,ConceptBoard b)
    {
        Fill(area,DirectorWorkbenchSkin.Well);
        var points=new List<Vector3>{b.cameraPosition};var names=new List<string>{"机位"};
        var colors=new List<Color>{DirectorWorkbenchSkin.Gold};
        foreach(var foot in b.feet){
            var a=P.actors.Find(actor=>actor.id==foot.actor);if(a==null)continue;
            StagePlayback.Route(a,b.frame,out var origin,out _);
            points.Add(origin);names.Add(a.name+" · 原");colors.Add(DirectorWorkbenchSkin.Muted);
            if(b.GroundPoint(foot.uv,out var ground)){points.Add(ground);names.Add(a.name);colors.Add(DirectorWorkbenchSkin.Accent);}
        }
        var bounds=new Bounds(points[0],new Vector3(4,0,4));foreach(var p in points)bounds.Encapsulate(p);
        float s=Mathf.Min((area.width-96)/bounds.size.x,(area.height-80)/bounds.size.z);
        for(int i=0;i<points.Count;i++){
            var delta=points[i]-bounds.center;
            MarkFoot(area,area.center+new Vector2(delta.x*s,-delta.z*s),names[i],colors[i]);
        }
    }
    void BoardControls(DirectorDeskColumn c,ConceptBoard b)
    {
        Section(c,"拍摄标定");var shot=P.shots.Find(s=>s.id==b.shot);
        Small(c,(shot?.name??"已移除镜头")+"    /    "+b.frame+" f");
        Small(c,b.canvasWidth+" × "+b.canvasHeight+"    /    "+b.focal.ToString("0.#")+" mm");
        Small(c,"片门 "+b.sensor.x.ToString("0.#")+" × "+b.sensor.y.ToString("0.#")+" mm · "+b.gateFit);
        Small(c,"PNG "+b.imageWidth+" × "+b.imageHeight);
        Text(c.Row(49),"单张图需要已知地面与机位。调整机位后，可在所选帧重新绑定，脚点仍保留在原图。",m_BoardWrap);
        if(shot!=null&&!string.IsNullOrEmpty(shot.target))Text(c.Row(42),"当前镜头正在跟随演员。写入走位后，跟拍机位可能改变构图。",m_BoardWrap);
        if(B(c.Row(),"到绑定帧校准镜头")){m_App.Seek(Mathf.Clamp(b.frame,0,Last));m_BoardOpen=false;if(shot!=null)Select(View.Shot,shot.id);}
        if(B(c.Row(),"用当前机位重新绑定 · "+Frame+" f")){m_App.RebindBoard(b);m_BoardNote="已读入当前机位与画幅。";}
        Section(c,"地面高度（米）");
        var edit=c.Row();m_BoardHeight=GUI.TextField(new Rect(edit.x,edit.y,edit.width-66,edit.height),m_BoardHeight,m_Skin.Field);
        if(B(new Rect(edit.xMax-61,edit.y,61,edit.height),"设置")){
            if(float.TryParse(m_BoardHeight,NumberStyles.Float,CI,out float y)&&!float.IsNaN(y)&&!float.IsInfinity(y)){
                if(y!=b.groundY)m_App.Edit("设置分镜图地面高度",()=>b.groundY=y);m_BoardNote="";
            }else m_BoardNote="请填写以米为单位的地面高度。";
        }
        Section(c,"脚点预览  "+b.feet.Count);
        foreach(var foot in b.feet.ToArray()){
            var actor=P.actors.Find(a=>a.id==foot.actor);
            bool hit=b.GroundPoint(foot.uv,out var pos);var row=c.Row(24,4);
            Text(new Rect(0,row.y,row.width-45,row.height),(actor?.name??foot.actorName)+(hit?"   "+pos.x.ToString("0.00")+", "+pos.z.ToString("0.00")+" m":"   无前向交点"),m_Skin.Detail);
            if(B(new Rect(row.xMax-42,row.y,42,row.height),"移除"))m_App.Edit("移除脚点",()=>b.feet.Remove(foot));
        }
        bool ok=b.CanApply(P,out var reason);bool prev=GUI.enabled;GUI.enabled=prev&&ok;
        if(B(c.Row(34),"确认写入走位",false,true)){m_App.ApplyBoard(b);m_BoardNote="已写入走位，可在时间线编辑或撤销。";}
        GUI.enabled=prev;
        Text(c.Row(56),!ok&&b.feet.Count>0?reason:string.IsNullOrEmpty(m_BoardNote)?reason:m_BoardNote,m_BoardWrap);
        if(B(c.Row(),"移除此分镜图")){m_App.Edit("移除分镜图",()=>P.boards.Remove(b));SelectBoard(P.boards.Count>0?P.boards[0]:null);}
    }
}
