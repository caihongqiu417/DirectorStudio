using System;
using System.IO;
using UnityEngine;

public sealed class ClipReviewWindowProbe : MonoBehaviour
{
    DirectorApp app;
    string path,last;
    void Start(){app=GetComponent<DirectorApp>();path=Environment.GetEnvironmentVariable("DIRECTOR_REVIEW_WINDOW");}
    void LateUpdate(){
        if(string.IsNullOrEmpty(path)||app.Project==null)return;
        string current=string.Join(" ",new[]{app.Reviewing.ToString(),app.Frame.ToString(),app.ReviewIn.ToString(),
            app.ReviewOut.ToString(),app.ReviewHalf.ToString(),app.ReviewLoop.ToString(),app.Playing.ToString(),
            app.CachedFrames.ToString(),app.WatchingPlayblast.ToString(),app.ReviewSkipped.ToString(),app.ReviewEveryFrame.ToString()});
        if(current==last)return;
        last=current;File.WriteAllText(path,current);
    }
}
