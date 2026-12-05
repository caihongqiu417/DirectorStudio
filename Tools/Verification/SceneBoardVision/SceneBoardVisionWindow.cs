using System;
using System.IO;
using System.Linq;
using UnityEngine;

public sealed class SceneBoardVisionWindow : MonoBehaviour
{
    string file,previous;
    DirectorApp app;
    DirectorWorkbench desk;
    void Awake()
    {
        // 这个私有 Player 有独立的 companyName 与设置。只预设服务地址，所有创作操作由窗口鼠标键盘完成。
        PlayerPrefs.SetString("director.retake.url",Environment.GetEnvironmentVariable("DIRECTOR_SCENE_MODEL"));
    }
    void Start(){app=GetComponent<DirectorApp>();desk=GetComponent<DirectorWorkbench>();file=Environment.GetEnvironmentVariable("DIRECTOR_VISION_WINDOW");}
    void LateUpdate()
    {
        if(string.IsNullOrEmpty(file)||app.Project==null)return;
        string state=desk.VisionState+"\n"+JsonUtility.ToJson(app.Project);
        if(previous==state)return;
        previous=state;File.WriteAllText(file,state);
    }
}
public sealed partial class DirectorWorkbench
{
    internal string VisionState=>(sceneBoards?.panels.Count??0)+" "+(visionSuggestions?.Count??0)+" "+
        (visionSuggestions?.Count(s=>s.accepted)??0)+" "+(scenePlan?.Ready??false)+" "+visionNotice;
}
