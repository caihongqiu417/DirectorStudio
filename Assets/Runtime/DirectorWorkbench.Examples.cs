using System.Collections.Generic;
using System.IO;
using UnityEngine;

public sealed partial class DirectorWorkbench
{
    readonly Dictionary<string,Texture2D> examplePictures=new Dictionary<string,Texture2D>();
    int exampleCategory;
    Vector2 exampleScroll;
    readonly string[] categories={"剧情与表演","数字艺术","布景","物理与互动"};
    readonly string[][] exampleIds={
        new[]{"LayerRehearsal","HarborLetter","PairedCast","MotionTiming","BoardStudy","ElliePerformance","MandarinLipStudy","MotionPartnerRehearsal","MotionPartnerContact","PartnerClasp"},
        new[]{"AntiqueCamera","PainterPortrait","SoftboxTurntable","LanternEnsemble","PortraitSoftboxStudy","BrushedCopper"},
        new[]{"Tidewatch","RainShelter","RidgeWalk","WallStudy","RouteStudy"},
        new[]{"PropPhysics","TwoHands","ClothStudy","JointShapeStudy","WearStudy","BvhExchange"}
    };
    readonly string[][] exampleTitles={
        new[]{"边走边举手 · 分层表演","海港来信 · Einar 与画外对白","同系角色 · 双人对戏","蓄力与释放 · 动作曲线","两幅分镜 · 从脚点走位","开放电影演员 · Ellie 的表演研究","普通话对白 · 口型校对","牵引与抵住 · 双人同期动捕","牵引与抵住 · 手部接触","双人牵引 · 握紧与松手"},
        new[]{"旧相机 · 黄铜与皮腔","灯下的绘师 · 竖幅","柔光箱转台 · 物件动效","海上纸灯 · 错峰排演","人像柔光箱 · 横竖对照","拉丝铜饰 · 高光方向"},
        new[]{"岸边候潮 · 海港外景","雨中木屋 · 室内","山脊步道 · 可塑地形","窗边的桌子 · 模块布景","路线排练 · 绕过桌墙"},
        new[]{"桌边落物与推箱","伸手与交接","风中的旗面 · 网格布","屈肘 · 关节驱动修形","领航罗盘 · 穿戴与递交","渡口的罗盘 · 给演员换动作"}
    };

    Texture2D ExamplePicture(string id)
    {
        if(examplePictures.TryGetValue(id,out var value))return value;
        string file=Path.Combine(Application.streamingAssetsPath,"Examples","Previews",id+".jpg");
        if(File.Exists(file)){
            value=new Texture2D(2,2,TextureFormat.RGB24,false);
            if(!value.LoadImage(File.ReadAllBytes(file),true)){Destroy(value);value=null;}
        }
        examplePictures[id]=value;
        return value;
    }

    void CloseExamplePictures()
    {
        foreach(var pic in examplePictures.Values)if(pic!=null)Destroy(pic);
        examplePictures.Clear();
    }

    void ExampleDialog()
    {
        float width=Mathf.Min(800,m_Width-60);
        bool scroll=exampleIds[exampleCategory].Length>6;
        float card=(width-48-(scroll?18:0))/3;
        float photo=card*200/360;
        float block=photo+34;
        var r=new Rect((m_Width-width)/2,(m_Height-120-block*2)/2,width,120+block*2);
        Surface(r);
        Text(new Rect(r.x+16,r.y+8,r.width-150,35),"从示例开始",m_Skin.Heading);
        if(B(new Rect(r.xMax-84,r.y+8,68,29),"关闭"))m_Modal=Modal.None;
        var tabs=new Rect(r.x+16,r.y+51,r.width-32,29);
        for(int i=0;i<categories.Length;i++)if(B(Part(tabs,i,categories.Length),categories[i],exampleCategory==i) && exampleCategory!=i){exampleCategory=i;exampleScroll=Vector2.zero;return;}
        var grid=new Rect(r.x+16,r.y+96,r.width-32,2*block+8);
        if(scroll){
            int rows=(exampleIds[exampleCategory].Length+2)/3;
            exampleScroll=GUI.BeginScrollView(grid,exampleScroll,new Rect(0,0,3*card+16,rows*(block+8)-8));
        }
        for(int i=0;i<exampleIds[exampleCategory].Length;i++){
            string id=exampleIds[exampleCategory][i],title=exampleTitles[exampleCategory][i];
            float x=(scroll?0:grid.x)+(i%3)*(card+8),y=(scroll?0:grid.y)+(i/3)*(block+8);
            var pic=new Rect(x,y,card,photo);
            var texture=ExamplePicture(id);
            if(texture!=null)GUI.DrawTexture(pic,texture,ScaleMode.ScaleToFit);
            if(GUI.Button(pic,GUIContent.none,GUIStyle.none)||B(new Rect(x,pic.yMax,card,29),title)){
                OpenListedExample(id);
            }
        }
        if(scroll)GUI.EndScrollView();
    }

    internal void OpenListedExample(string id)
    {
        m_Modal=Modal.None;var previous=P;m_App.OpenExample(id);if(P==previous)return;m_LeftTab="片场";
        if(id=="LayerRehearsal"){
            var a=P.actors[0];Select(View.Cast,a.id);m_Tab="表演";
            m_Action=a.actions.FindIndex(q=>q.Region==ActionRegion.RightArm);m_ExpandedTracks=true;
            m_App.Seek(a.actions[m_Action].start+a.actions[m_Action].blend+6);
        }else if(id=="MandarinLipStudy" && P.dialogue.Count>0 && P.dialogue[0].lips!=null){
            var d=P.dialogue[0];Select(View.Dialogue,d.id);showLips=true;
            var shape=d.lips.segments.Find(k=>k.shape!="X" && k.shape!="A");if(shape!=null)SelectLip(d,shape);
        }else if(id=="LanternEnsemble" && P.props.Count>0){
            var prop=P.props[0];Select(View.Prop,prop.id);ensembleSource=prop.id;m_App.Seek(26);
        }else if(id=="PartnerClasp" && P.contacts.Count>0){
            var touch=P.contacts[0];
            Select(View.Cast,touch.actor);m_Tab="接触";m_ContactMode="手部接触";m_ContactId=touch.id;
            m_App.Seek(touch.start+Mathf.Min(touch.fadeIn+touch.hold-1,touch.loadDelay+touch.fadeIn));
        }else if(id=="BvhExchange" && P.actors.Count>0){
            Select(View.Cast,P.actors[0].id);m_Tab="表演";m_App.Seek(24);
        }else if(id=="RouteStudy"){OpenRouteExample();
        }else if(id=="JointShapeStudy" && P.actors.Count>0){
            Select(View.Cast,P.actors[0].id);m_Tab="姿势";m_JointShapesOpen=true;m_App.Seek(24);
        }else Select(View.Project);
    }
}
