using System;
using System.IO;
using UnityEngine;

/* 只观察普通工作台；自动化通过目标窗口的鼠标、键盘提交编辑。 */
public sealed class SceneBoardWindowProbe : MonoBehaviour
{
    DirectorApp app;
    DirectorWorkbench desk;
    string output,last="";
    void Start(){
        app=GetComponent<DirectorApp>();desk=GetComponent<DirectorWorkbench>();
        output=Environment.GetEnvironmentVariable("DIRECTOR_BOARD_WINDOW");
    }
    void LateUpdate(){
        if(string.IsNullOrEmpty(output)||app.Project==null)return;
        string summary=app.Revision+" "+app.Frame+" "+desk.SceneBoardWindowState;
        if(summary==last)return;
        last=summary;
        File.WriteAllText(output+".work",summary);
        File.WriteAllText(output,JsonUtility.ToJson(app.Project));
    }
}

public sealed partial class DirectorWorkbench
{
    internal string SceneBoardWindowState=>sceneBoardOpen+" "+(sceneBoards?.panels.Count??0)+" "+(scenePlan?.Ready??false)+" "+scenePasteOpen+" "+m_UIScale;
}
