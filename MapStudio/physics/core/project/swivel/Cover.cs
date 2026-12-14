// Capture the previous take and the proposal without changing the saved document.
public sealed partial class ReadbackProbe {
    [Serializable] sealed class CoverPlan {
        public string parent;
        public int first,last;
    }
    void CaptureCover(string path){
        var cue=app.Project.handoffs.Single();
        var plan=JsonUtility.FromJson<CoverPlan>(File.ReadAllText(path+".cover.json"));
        var original=cue.holdTrack;
        if(plan.first<0||plan.last<plan.first||plan.last>=app.Project.duration||
            !plan.parent.StartsWith("EX1."))throw new InvalidDataException("Bad coverage range");
        void Capture(string destination,string tape){
            cue.holdTrack=tape;
            // Leave the previous frame before sampling the first frame again.
            app.Seek(plan.first==0?app.Project.duration-1:0);
            using(var cover=OpenArmCover(destination,new[]{cue.giver,cue.receiver},plan.first,plan.last)){
                for(int t=plan.first;t<=plan.last;t++){
                    app.Seek(t);
                    var status=app.Stage.HoldState(cue.id);
                    if(status!=""&&status!="已应用双臂避让")throw new InvalidDataException(status);
                    cover.Capture(t,String.Empty);
                }
            }
        }
        try{
            Capture(Path.Combine(Path.GetDirectoryName(path),"parent",Path.GetFileName(path)),plan.parent);
            Capture(path,original);
        }finally{
            cue.holdTrack=original;
            app.Seek(0);
        }
    }
}
