using System;
using System.Linq;
using System.Text.RegularExpressions;
using UnityEngine;

public sealed partial class DirectorWorkbench
{
    SceneBoardDraft sceneBoards;
    SceneBoardPlan scenePlan;
    DirectorProject sceneBoardOwner;
    string scenePanelId="",sceneExisting="",sceneCastAsset="",sceneMessage="",scenePaste="",sceneMarker="";
    bool scenePasteOpen,sceneBoardOpen,sceneMarking;
    Vector2 sceneListScroll,sceneEditScroll,scenePreviewScroll;
    Texture2D scenePhoto;
    string scenePhotoPanel="";
    float sceneListHeight=460,sceneEditHeight=690,scenePreviewHeight=460;
    partial void SceneBoardAssistant(DirectorDeskColumn c,SceneBoardDraft draft);
    partial void SceneBoardModelClosed();
    partial void SceneBoardVisionPins(Rect photo,SceneBoardPanel panel);

    void OpenSceneBoards()
    {
        if(m_App.Playing)m_App.TogglePlay();
        if(sceneBoardOwner!=P||sceneBoards==null){
            sceneBoardOwner=P;sceneBoards=new SceneBoardDraft{gap=Mathf.RoundToInt(P.fps*.25f)};
            scenePlan=null;scenePanelId=sceneExisting=scenePaste=sceneMessage="";scenePasteOpen=false;
            sceneListScroll=sceneEditScroll=scenePreviewScroll=Vector2.zero;
        }
        m_BoardOpen=false;sceneBoardOpen=true;
    }

    void CloseSceneBoards()
    {
        SceneBoardModelClosed();sceneBoardOpen=false;ClearScenePhoto();
    }

    void ClearScenePhoto(){if(scenePhoto)Destroy(scenePhoto);scenePhoto=null;scenePhotoPanel="";}
    void InvalidateSceneBoardPreview(){scenePlan=null;sceneMessage="";ClearScenePhoto();}

    void AddScenePanel(ConceptBoard source)
    {
        var panel=sceneBoards.Add(source,P.fps);
        scenePanelId=panel.id;InvalidateSceneBoardPreview();
    }

    void SceneBoardsWindow()
    {
        if(sceneBoardOwner!=P){CloseSceneBoards();return;}
        if(Event.current.type==EventType.KeyDown&&Event.current.keyCode==KeyCode.Escape){
            CloseSceneBoards();Event.current.Use();return;
        }
        m_BoardWrap=m_BoardWrap??new GUIStyle(m_Skin.Detail){wordWrap=true};
        Fill(new Rect(0,0,m_Width,m_Height),DirectorWorkbenchSkin.Background);
        Text(new Rect(17,6,330,36),"多图与剧本起场",m_Skin.ProjectTitle);
        if(B(new Rect(m_Width-125,9,110,31),"返回片场"))CloseSceneBoards();
        float left=Mathf.Clamp(m_Width*.22f,205,300),right=Mathf.Clamp(m_Width*.32f,295,450);
        var listBox=new Rect(0,50,left,m_Height-50);
        var editBox=new Rect(left+4,50,m_Width-left-right-8,m_Height-50);
        var planBox=new Rect(m_Width-right,50,right,m_Height-50);
        Surface(listBox);Surface(editBox);Surface(planBox);
        var c=StartScroll(new Rect(8,59,left-16,listBox.height-16),ref sceneListScroll,sceneListHeight);
        Section(c,"图序");
        if(B(c.Row(30),"＋ 多图文件夹",false,true))PickSceneImages(true);
        if(B(c.Row(28),"＋ 单张 PNG"))PickSceneImages(false);
        if(P.boards.Count>0){
            var ids=P.boards.Select(b=>b.id).ToArray();
            sceneExisting=ScriptChoice(c.Row(29),sceneExisting,ids,id=>P.boards.Find(b=>b.id==id).name);
            if(B(c.Row(27),"＋ 使用这张工程分镜"))AddScenePanel(P.boards.Find(b=>b.id==sceneExisting));
        }
        for(int i=0;i<sceneBoards.panels.Count;i++){
            var panel=sceneBoards.panels[i];
            if(B(c.Row(30),(i+1)+"　"+panel.title,panel.id==scenePanelId)){
                scenePanelId=panel.id;scenePasteOpen=false;sceneEditScroll=Vector2.zero;
            }
        }
        if(sceneBoards.panels.Count>0&&B(c.Row(29),"粘贴整场剧本",scenePasteOpen))scenePasteOpen=!scenePasteOpen;
        sceneListHeight=c.Y+10;GUI.EndScrollView();

        c=StartScroll(new Rect(editBox.x+10,59,editBox.width-20,editBox.height-16),ref sceneEditScroll,sceneEditHeight);
        var selected=sceneBoards.panels.Find(p=>p.id==scenePanelId);
        if(scenePasteOpen)ScenePasteControls(c);
        else if(selected!=null)ScenePanelControls(c,selected);
        else Text(c.Row(80),"选择装有 PNG 的文件夹，或逐张加入。列表按文件名排列，选中后可换序。",m_BoardWrap);
        sceneEditHeight=c.Y+10;GUI.EndScrollView();

        float bottom=93;
        c=StartScroll(new Rect(planBox.x+10,59,right-20,planBox.height-bottom-16),ref scenePreviewScroll,scenePreviewHeight);
        SceneCastControls(c);
        SceneBoardAssistant(c,sceneBoards);
        Section(c,"整场预排");
        if(scenePlan!=null&&scenePlan.revision!=m_App.Revision)InvalidateSceneBoardPreview();
        Small(c,"第 "+m_App.SceneBoardStart()+" 帧起场　·　"+P.fps+" fps");
        if(scenePlan!=null){
            if(!scenePlan.Ready)Text(c.Row(55),scenePlan.issue,m_BoardWrap);
            else{
                Small(c,scenePlan.shots.Count+" 个机位　"+scenePlan.dialogue.Count+" 句对白　至 "+(scenePlan.end-1)+" 帧");
                if(scenePlan.moves.Count>0)Small(c,"写入 "+scenePlan.moves.Count+" 名演员的走位");
                for(int i=0;i<scenePlan.shots.Count;i++){
                    var shot=scenePlan.shots[i];int end=i+1<scenePlan.shots.Count?scenePlan.shots[i+1].start:scenePlan.end;
                    if(B(c.Row(28),shot.start+"–"+(end-1)+" f　"+shot.name,scenePanelId==sceneBoards.panels[i].id)){
                        scenePanelId=sceneBoards.panels[i].id;scenePasteOpen=false;
                    }
                    foreach(var d in scenePlan.dialogue.Where(d=>d.start>=shot.start&&d.start<end))
                        Text(c.Row(47),d.start+" f　"+ContactActorName(d.actor)+" → "+ContactActorName(d.listener)+"\n"+d.text,m_BoardWrap);
                }
            }
        }
        if(sceneMessage.Length>0)Text(c.Row(50),sceneMessage,m_BoardWrap);
        scenePreviewHeight=c.Y+10;GUI.EndScrollView();
        if(B(new Rect(planBox.x+10,m_Height-82,right-20,32),"预览整场")){
            if(!scenePasteOpen||string.IsNullOrWhiteSpace(scenePaste)||AssignSceneScripts()){
                ClearScenePhoto();scenePlan=m_App.PreviewBoardScene(sceneBoards);sceneMessage="";
            }
        }
        bool enabled=GUI.enabled;GUI.enabled=enabled&&scenePlan!=null&&scenePlan.Ready&&!scenePasteOpen;
        if(B(new Rect(planBox.x+10,m_Height-44,right-20,33),"写入机位、分镜与对白",false,true)){
            if(m_App.ApplyBoardScene(sceneBoards,scenePlan)){
                var first=scenePlan.shots[0];CloseSceneBoards();sceneBoards=null;scenePlan=null;
                Select(View.Shot,first.id);m_App.Seek(first.start);
            }else{InvalidateSceneBoardPreview();sceneMessage=m_App.Status;}
        }
        GUI.enabled=enabled;
    }

    void PickSceneImages(bool folder)
    {
        var draft=sceneBoards;
        m_App.PickSceneBoardImages(folder,boards=>{
            if(!sceneBoardOpen||sceneBoards!=draft)return;
            foreach(var board in boards)AddScenePanel(board);
            scenePasteOpen=false;
        });
    }

    void SceneCastControls(DirectorDeskColumn c)
    {
        Section(c,"对戏演员");
        if(P.actors.Count<2){
            string[] assets=m_App.Stage.ActorAssets();
            sceneCastAsset=ScriptChoice(c.Row(26),sceneCastAsset,assets,AssetDisplayName);
            if(assets.Length>0&&B(c.Row(27),P.actors.Count==0?"添加演员演甲":"添加演员演乙")){
                AddActor(sceneCastAsset);
                sceneCastAsset=assets.FirstOrDefault(a=>a!=sceneCastAsset)??sceneCastAsset;
            }
            if(P.actors.Count<2){Small(c,"空镜可直接排入。双人对白请为甲、乙选角。");return;}
        }
        var ids=P.actors.Select(a=>a.id).ToArray();
        var pair=c.Row(29);
        var a=ScriptChoice(Part(pair,0,2),sceneBoards.first,ids,id=>"甲 "+ContactActorName(id));
        var b=ScriptChoice(Part(pair,1,2),sceneBoards.second,ids.Where(id=>id!=a).ToArray(),id=>"乙 "+ContactActorName(id));
        if(a!=sceneBoards.first||b!=sceneBoards.second){sceneBoards.first=a;sceneBoards.second=b;InvalidateSceneBoardPreview();}
    }

    void ScenePanelControls(DirectorDeskColumn c,SceneBoardPanel panel)
    {
        Section(c,"当前分镜");
        if(scenePlan!=null&&scenePlan.Ready){
            var controls=c.Row(28);
            bool showing=scenePhoto&&scenePhotoPanel==panel.id;
            if(B(Part(controls,0,2),"看原图",!showing))ClearScenePhoto();
            if(B(Part(controls,1,2),"试拍此机位",showing)){
                ClearScenePhoto();
                scenePhoto=m_App.PreviewSceneBoardCamera(scenePlan,sceneBoards.panels.IndexOf(panel));scenePhotoPanel=panel.id;
            }
        }
        var image=c.Row(155);ReadBoardImage(panel.board);Fill(image,Color.black);
        var photo=ConceptBoard.Fit(image,(float)panel.board.imageWidth/panel.board.imageHeight);
        bool original=scenePhoto==null||scenePhotoPanel!=panel.id;
        if(!original)GUI.DrawTexture(image,scenePhoto,ScaleMode.ScaleToFit);
        else{
            if(m_BoardImage!=null)GUI.DrawTexture(photo,m_BoardImage);
            SceneBoardVisionPins(photo,panel);
            foreach(var foot in panel.board.feet)
                MarkFoot(photo,new Vector2(photo.x+foot.uv.x*photo.width,photo.y+foot.uv.y*photo.height),ContactActorName(foot.actor),DirectorWorkbenchSkin.Gold);
        }
        if(original&&sceneMarking&&Event.current.type==EventType.MouseDown&&Event.current.button==0&&photo.Contains(Event.current.mousePosition)){
            var actor=P.actors.Find(a=>a.id==sceneMarker);
            if(actor!=null){
                var foot=panel.board.feet.Find(f=>f.actor==actor.id);
                if(foot==null){foot=new BoardFoot{actor=actor.id};panel.board.feet.Add(foot);}
                foot.actorName=actor.name;
                var mouse=Event.current.mousePosition;
                foot.uv=new Vector2((mouse.x-photo.x)/photo.width,(mouse.y-photo.y)/photo.height);
                InvalidateSceneBoardPreview();Event.current.Use();
            }
        }
        if(P.actors.Count>0){
            var foot=c.Row(27);
            if(B(Part(foot,0,2),"图上标脚点",sceneMarking))sceneMarking=!sceneMarking;
            sceneMarker=ScriptChoice(Part(foot,1,2),sceneMarker,P.actors.Select(a=>a.id).ToArray(),ContactActorName);
            if(sceneMarking){
                Small(c,"点击原图上的脚底。脚点据导入时的机位和地面求解。");
                if(panel.board.feet.Any(f=>f.actor==sceneMarker)&&B(c.Row(26),"清除此演员在本图的标记")){
                    panel.board.feet.RemoveAll(f=>f.actor==sceneMarker);InvalidateSceneBoardPreview();
                }
            }
        }
        if(panel.board.feet.Count>0&&B(c.Row(27),"整场按图上脚点写入走位",sceneBoards.placeFeet)){
            sceneBoards.placeFeet=!sceneBoards.placeFeet;InvalidateSceneBoardPreview();
        }
        Small(c,"镜头名");
        string title=GUI.TextField(c.Row(28),panel.title,m_Skin.Field);
        if(title!=panel.title){panel.title=title;InvalidateSceneBoardPreview();}
        var order=c.Row(28);int i=sceneBoards.panels.IndexOf(panel);
        int step=0;if(B(Part(order,0,3),"前移")&&i>0)step=-1;
        if(B(Part(order,1,3),"后移")&&i+1<sceneBoards.panels.Count)step=1;
        if(step!=0){sceneBoards.panels.RemoveAt(i);sceneBoards.panels.Insert(i+step,panel);InvalidateSceneBoardPreview();}
        if(B(Part(order,2,3),"移出草案")){
            sceneBoards.panels.Remove(panel);scenePanelId=sceneBoards.panels.FirstOrDefault()?.id??"";
            InvalidateSceneBoardPreview();return;
        }
        string[] modes={"board","pair","first","second"};string[] labels={"图片标定机位","双人全景","甲的反打","乙的反打"};
        string framing=ScriptChoice(c.Row(29),panel.framing,modes,mode=>labels[Array.IndexOf(modes,mode)]);
        if(framing!=panel.framing){panel.framing=framing;InvalidateSceneBoardPreview();}
        var row=c.Row(30);
        if(B(Part(row,0,3),"− 半秒")){panel.holdFrames=Math.Max(1,panel.holdFrames-Math.Max(1,P.fps/2));InvalidateSceneBoardPreview();}
        Text(Part(row,1,3),panel.holdFrames+" 帧",m_Skin.Center);
        if(B(Part(row,2,3),"＋ 半秒")){panel.holdFrames+=Math.Max(1,P.fps/2);InvalidateSceneBoardPreview();}
        Small(c,"每行「甲：台词」或「乙：台词」。对白较长会延长本镜。");
        var style=new GUIStyle(m_Skin.Field){wordWrap=true,alignment=TextAnchor.UpperLeft};
        var text=c.Row(Mathf.Clamp(style.CalcHeight(new GUIContent(panel.script+"\n"),row.width),98,600));
        string script=GUI.TextArea(text,panel.script,style);
        if(script!=panel.script){panel.script=script;InvalidateSceneBoardPreview();}
    }

    void ScenePasteControls(DirectorDeskColumn c)
    {
        Section(c,"粘贴整场剧本");
        Text(c.Row(47),"每张图写一段。段与段之间空一行，或单独写一行 ---。每句用「甲：」或「乙：」开头。",m_BoardWrap);
        var style=new GUIStyle(m_Skin.Field){wordWrap=true,alignment=TextAnchor.UpperLeft};
        string typed=GUI.TextArea(c.Row(230),scenePaste,style);
        if(typed!=scenePaste){scenePaste=typed;InvalidateSceneBoardPreview();}
        if(B(c.Row(31),"按图序分配台词"))AssignSceneScripts();
    }

    bool AssignSceneScripts()
    {
        string text=scenePaste.Trim().Replace("\r\n","\n").Replace('\r','\n');
        const string divider=@"(?m)^[ \t]*---[ \t]*$";
        string[] blocks=Regex.IsMatch(text,divider)?Regex.Split(text,divider):Regex.Split(text,@"\n[ \t]*\n(?:[ \t]*\n)*");
        if(blocks.Length!=sceneBoards.panels.Count||string.IsNullOrWhiteSpace(text)){
            scenePlan=null;sceneMessage="当前 "+sceneBoards.panels.Count+" 张图，读到 "+blocks.Length+" 段。可用 --- 单独一行分镜。";return false;
        }
        for(int i=0;i<blocks.Length;i++)sceneBoards.panels[i].script=blocks[i].Trim();
        InvalidateSceneBoardPreview();scenePasteOpen=false;return true;
    }
}
