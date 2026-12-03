using System;
using System.IO;
using System.Threading;
using System.Threading.Tasks;

/* 文件选择和资源转换由道具与演员共用。只有当前工程在主线程接收完成结果。 */
public sealed partial class DirectorApp
{
    private Task<ModelConversionResult> modelTask;
    private CancellationTokenSource modelCancel;
    private Action<ModelConversionResult> receiveModel;
    public bool ImportingModel => modelTask != null;

    public void ChooseActorModel(Action<ModelConversionResult> imported) => ChooseModel("导入演员模型", imported);

    private void ChooseModel(string title, Action<ModelConversionResult> imported)
    {
        if (picker.Open || ImportingModel || Tracing || Exporting) return;
        var owner = Project;
        Run(() => picker.Choose(title, "三维模型", "glb;gltf;fbx;obj;vrm", false, WorkingDirectory(), "", file => {
            if (Project != owner) return;
            modelCancel = new CancellationTokenSource();
            modelTask = ModelConversion.ConvertAsync(file, modelCancel.Token);
            receiveModel = imported;
            Status = "正在读取模型和相邻素材　" + Path.GetFileName(file);
        }));
    }

    private void PollModel()
    {
        if (modelTask == null || !modelTask.IsCompleted || Exporting || Tracing) return;
        var finished = modelTask;
        var accept = receiveModel;
        modelTask = null;
        receiveModel = null;
        modelCancel.Dispose();
        modelCancel = null;
        Run(() => accept(finished.GetAwaiter().GetResult()));
    }

    public void CancelModelImport()
    {
        if (modelTask == null) return;
        var cancel = modelCancel;
        var finished = modelTask;
        modelTask = null;
        modelCancel = null;
        receiveModel = null;
        cancel.Cancel();
        finished.ContinueWith(t => { var problem = t.Exception; cancel.Dispose(); }, TaskScheduler.Default);
        Status = "已取消读取模型";
    }
}
