using UnityEngine;

public sealed partial class DirectorWorkbench
{
    void PictureSettings(DirectorDeskColumn c)
    {
        Section(c,"画幅与静帧");
        var row=c.Row(29);
        if(B(Part(row,0,3),"横幅",P.canvasWidth>P.canvasHeight))SetCanvas(1920,1080);
        if(B(Part(row,1,3),"竖幅",P.canvasWidth<P.canvasHeight))SetCanvas(1080,1620);
        if(B(Part(row,2,3),"方幅",P.canvasWidth==P.canvasHeight))SetCanvas(1440,1440);
        row=c.Row(45);Int(Part(row,0,2),"pxWidth","宽 / 像素",P.canvasWidth);Int(Part(row,1,2),"pxHeight","高 / 像素",P.canvasHeight);
        row=c.Row(45);Int(Part(row,0,2),"stillSpp","静帧采样 / 像素",P.pictureSamples);Int(Part(row,1,2),"spp","影片采样 / 像素",P.movieSamples);
        Int(c.Row(45),"bounces","光线反弹次数",P.rayBounces);
        Small(c,"定稿贴图上限 / 像素");
        row=c.Row(27);
        int[] detail={512,1024,2048,4096};
        for(int i=0;i<detail.Length;i++){
            int size=detail[i];if(B(Part(row,i,4),size.ToString(),P.textureDetail==size))Commit("修改定稿贴图精度",()=>P.textureDetail=size);
        }
        Num(c.Row(45),"shutter","快门角 / 度，0 冻结",P.shutterAngle);
        Apply(c,"应用画幅与质量",()=>{
            P.shutterAngle=F("shutter",P.shutterAngle,0,360);
            P.canvasWidth=I("pxWidth",P.canvasWidth,64,8192)/2*2;
            P.canvasHeight=I("pxHeight",P.canvasHeight,64,8192)/2*2;
            P.pictureSamples=I("stillSpp",P.pictureSamples,1,4096);
            P.movieSamples=I("spp",P.movieSamples,1,4096);
            P.rayBounces=I("bounces",P.rayBounces,1,12);
        });
        row=c.Row(31);
        if(B(Part(row,0,2),"成品 PNG",false,true))m_App.ChoosePicture(false);
        if(B(Part(row,1,2),"线性 EXR"))m_App.ChoosePicture(true);
        Small(c,"PNG 含画风。EXR 保留调色前的场景光照。");
        if(B(c.Row(31),"EXR 母版序列 · 新建 / 续算",false,true))m_App.ChooseMasterSequence();
        Small(c,"每帧半精度 ZIP EXR · 同步 48 kHz WAV / SRT");
        if(B(c.Row(29),"围绕当前焦点 · 新增四秒转台"))AddOrbit();
    }
    void SetCanvas(int w,int h)
    {
        Commit("切换作品画幅",()=>{P.canvasWidth=w;P.canvasHeight=h;});
    }
}
