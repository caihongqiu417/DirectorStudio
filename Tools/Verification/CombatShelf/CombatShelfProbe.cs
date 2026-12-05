using System;
using System.IO;
using UnityEngine;

/* 验收副本只读工作台状态。收藏、建工程、换角、排入和撤销都由实际窗口的鼠标或键盘发起。 */
public sealed class CombatShelfProbe : MonoBehaviour
{
    string output;
    DirectorApp app;
    DirectorWorkbench workbench;
    DirectorProject previous;
    string shelfState;
    int revision=-1, frame=-1;

    void Start()
    {
        output=Environment.GetEnvironmentVariable("DIRECTOR_SHELF_OBSERVE");
        app=GetComponent<DirectorApp>();
        workbench=GetComponent<DirectorWorkbench>();
    }

    void LateUpdate()
    {
        if(string.IsNullOrEmpty(output) || app.Project==null)return;
        string current=workbench.ObservedCombatShelf;
        if(current!=shelfState){
            shelfState=current;
            File.WriteAllText(output+".shelf",current);
        }

        if(app.Project==previous && app.Revision==revision && frame==app.Frame)return;
        previous=app.Project;
        revision=app.Revision;
        frame=app.Frame;
        File.WriteAllText(output,JsonUtility.ToJson(app.Project,true));
        File.WriteAllText(output+".frame",frame.ToString());
    }
}

public sealed partial class DirectorWorkbench
{
    // 脚本从窗口选择自己的收藏；读取文本核对选择后才能点击排入。
    internal string ObservedCombatShelf=>S("skillShelfName","我的交锋")+"\n"+chosenRecipe;
}
