using System.IO;
using UnityEngine;

public sealed partial class DirectorApp
{
    MasterSequence master;
    DirectorProject masterProject;
    internal int FinishedMasterFrames=>master?.NextFrame??0;
    public void ChooseMasterSequence()
    {
        if(Tracing||Exporting||picker.Open)return;
        Run(()=>picker.Choose("选择空文件夹创建母版，或选择已有母版文件夹继续输出","目录","@folder",false,WorkingDirectory(),"",ExportMasterPath));
    }
    public void ExportMasterPath(string folder)
    {
        if(Tracing||Exporting)return;
        Run(()=>{
            StopPlayback();EndDrag();outputReturnFrame=Frame;
            var snapshot=JsonUtility.FromJson<DirectorProject>(JsonUtility.ToJson(Project));
            master=MasterSequence.Open(folder,snapshot,ProjectPath,new DirectorAudio(gameObject),ExportWidth,ExportHeight,MovieSamples,PathBounces,useDenoise);
            masterProject=snapshot;Stage.Prepare(snapshot);
            Status="开始校验母版目录";Debug.Log("MASTER_OPEN "+Path.GetFullPath(folder)+" frames="+master.NextFrame);
        });
    }
    void AdvanceMaster()
    {
        if(!master.Ready){master.PrepareStep();Status=master.Progress;return;}
        if(master.NextFrame==masterProject.duration){
            master.Finish();EndMaster("已完成 EXR 母版序列、同步 WAV 和字幕");Debug.Log("MASTER_COMPLETE");
            if(commandRender)Application.Quit(0);return;
        }
        int frame=master.NextFrame;EvaluateScene(masterProject,frame);
        StartTrace(master.Info.width,master.Info.height,master.Info.samples,masterProject,frame);
    }
    void WriteMasterFrame()
    {
        // hdrUpload 直接来自按采样数归一化的场景光，显示曝光、LUT 和色调映射留给合成。
        master.WriteFrame(TraceFrame,hdrUpload.EncodeToEXR(Texture2D.EXRFlags.CompressZIP));
        int n=master.NextFrame;ReleaseTrace();Status="母版已写 "+n+" / "+masterProject.duration+" 帧";
        Debug.Log("MASTER_FRAME "+(n-1));
    }
    void EndMaster(string message)
    {
        var old=master;master=null;masterProject=null;
        try{ReleaseTrace();}
        finally{old?.Dispose();Stage.Prepare(Project);Frame=outputReturnFrame;Evaluate();Status=TraceStatus=message;}
    }
}
