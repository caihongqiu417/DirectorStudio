using System;
using System.Collections.Generic;
using System.IO;
using UnityEngine;

/* 私有验证程序集只观察工作台控件的真实绘制位置。输入由 Windows 窗口鼠标、键盘完成。 */
public sealed class ExampleWindowProbe : MonoBehaviour
{
    [Serializable] sealed class Item{public string label;public float x,y;}
    [Serializable] sealed class Rects{public List<Item> items=new List<Item>();}
    static readonly Rects frame=new Rects();
    static int last=-1;
    static string output;
    public static void Seen(Rect r,string label)
    {
        if(output==null||Event.current.type!=EventType.Repaint)return;
        if(last!=Time.frameCount){frame.items.Clear();last=Time.frameCount;}
        var p=GUIUtility.GUIToScreenPoint(r.center);
        // IMGUI 的滚动组原点以逻辑像素给出；本客户端在外层 GUI.matrix 统一做 DPI 缩放。
        p+=GUIUtility.GUIToScreenPoint(Vector2.zero)*(GUI.matrix.m00-1);
        frame.items.Add(new Item{label=label,x=p.x,y=p.y});
    }
    void Awake(){output=Environment.GetEnvironmentVariable("DIRECTOR_EXAMPLE_WINDOW");}
    void LateUpdate()
    {
        if(output==null||frame.items.Count==0)return;
        var app=GetComponent<DirectorApp>();
        File.WriteAllText(output,JsonUtility.ToJson(frame));
        File.WriteAllText(output+".project",JsonUtility.ToJson(app.Project));
    }
}
