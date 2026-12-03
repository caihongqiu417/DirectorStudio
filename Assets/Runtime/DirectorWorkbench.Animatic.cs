using System.Linq;
using UnityEngine;

public sealed partial class DirectorWorkbench
{
    int storyboardView;
    float boardWipe=.5f;
    bool boardEditTiming;
    string timingBoard="";
    void ShowAnimatic(Rect target)
    {
        var board=Animatic.Panel(P,Frame,out int next);
        float visible=storyboardView==2?target.width*boardWipe:target.width;
        GUI.BeginGroup(new Rect(target.x,target.y,visible,target.height));
        var area=new Rect(0,0,target.width,target.height);
        Fill(area,Color.black);
        if(board!=null){
            ReadBoardImage(board);
            if(m_BoardImage!=null){
                var dest=ConceptBoard.Fit(area,(float)board.imageWidth/board.imageHeight);
                GUI.DrawTextureWithTexCoords(dest,m_BoardImage,Animatic.Crop(board,Frame,next),false);
            }
        }else Text(area,"此帧尚无分镜图",m_Skin.Center);
        GUI.EndGroup();
        if(storyboardView==2)Fill(new Rect(target.x+visible-1,target.y,2,target.height),DirectorWorkbenchSkin.Gold);
    }

    void BoardTiming(DirectorDeskColumn c,ConceptBoard b)
    {
        if(B(c.Row(29),"动态分镜 · 剪辑与推拉",boardEditTiming))boardEditTiming=!boardEditTiming;
        if(!boardEditTiming)return;
        if(timingBoard!=b.id){timingBoard=b.id;m_Drafts.Clear();}
        int cut=Animatic.At(b);Int(c.Row(43),"boardCut","预演切入 / 帧",cut);
        var row=c.Row(45);Num(Part(row,0,2),"boardZoomA","起始画幅倍率",Mathf.Max(1,b.zoomIn));Num(Part(row,1,2),"boardZoomB","结束画幅倍率",Mathf.Max(1,b.zoomOut));
        row=c.Row(45);Num(Part(row,0,2),"boardPanX","结束偏右 −1 至 1",b.pan.x);Num(Part(row,1,2),"boardPanY","结束偏上 −1 至 1",b.pan.y);
        Apply(c,"写入分镜剪辑",()=>{b.separateCut=true;b.cut=I("boardCut",cut,0,Last);
            b.zoomIn=F("boardZoomA",Mathf.Max(1,b.zoomIn),1,6);b.zoomOut=F("boardZoomB",Mathf.Max(1,b.zoomOut),1,6);
            b.pan=new Vector2(F("boardPanX",b.pan.x,-1,1),F("boardPanY",b.pan.y,-1,1));});
        if(B(c.Row(28),"从这张开始试播")){
            m_BoardOpen=false;storyboardView=1;m_App.Seek(Animatic.At(b));m_App.TogglePlay();
        }
        if(B(c.Row(27),"全部按图序排 · 每张 2 秒"))Commit("排列动态分镜",()=>{
            for(int i=0;i<P.boards.Count;i++){P.boards[i].separateCut=true;P.boards[i].cut=i*P.fps*2;}
            P.duration=Mathf.Max(P.duration,P.boards.Count*P.fps*2);
        });
        if(B(c.Row(28),"导出动态分镜 MP4"))m_App.ChooseAnimatic();
    }
}
