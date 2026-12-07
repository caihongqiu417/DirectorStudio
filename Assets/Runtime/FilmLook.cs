using System;
using System.Collections.Generic;
using UnityEngine;

public enum LookScope { Project, Scene, Shot }

// 节点按导演排列的顺序求值。所有镜头默认引用工程上的同一组节点。
[Serializable]
public class LookNode
{
    public string kind;
    public float amount;
    public string cube="",cubeName="";
    public bool enabled=true;
    public LookNode(string kind,float amount){this.kind=kind;this.amount=amount;}
}

[Serializable]
public class FilmLook
{
    public string name="原色";
    public string reference="", workflowJson="", workflowName="", referenceNote="";
    public Color shadow = new Color(.24f,.40f,.53f), highlight=new Color(.88f,.61f,.36f);
    public float protectSkin=.7f, atmosphere, airDensity=.008f, environmentEV;
    public Color airTint=new Color(.55f,.64f,.69f);
    public List<LookNode> nodes=new List<LookNode>();
    // 镜头质感。旧作品这几项为零，画面保持原样。
    public float bloom,vignette,exposureEV;
    public bool filmic;
    public static FilmLook Preset(string name)
    {
        var look=new FilmLook{name=name};
        if(name=="海雾青灰")
        {
            look.shadow=new Color(.20f,.41f,.49f);look.highlight=new Color(.81f,.70f,.50f);
            look.nodes.Add(new LookNode("Exposure",.12f));look.nodes.Add(new LookNode("Contrast",.10f));
            look.nodes.Add(new LookNode("Saturation",-.20f));look.nodes.Add(new LookNode("Split",.35f));
        }
        else if(name=="落日琥珀")
        {
            look.shadow=new Color(.28f,.29f,.47f);look.highlight=new Color(.98f,.56f,.25f);
            look.nodes.Add(new LookNode("Exposure",.02f));look.nodes.Add(new LookNode("Contrast",.12f));
            look.nodes.Add(new LookNode("Split",.40f));look.nodes.Add(new LookNode("Saturation",.06f));
        }
        else if(name=="雨夜靛蓝")
        {
            look.shadow=new Color(.15f,.24f,.47f);look.highlight=new Color(.53f,.7f,.81f);
            look.nodes.Add(new LookNode("Exposure",-.38f));look.nodes.Add(new LookNode("Split",.48f));
            look.nodes.Add(new LookNode("Saturation",-.17f));look.nodes.Add(new LookNode("Lift",.06f));
        }
        if(name!="原色"){look.atmosphere=.42f;look.airTint=Color.Lerp(look.shadow,look.highlight,.47f);}
        if(name=="雨夜靛蓝"){look.environmentEV=-.45f;look.airDensity=.015f;}
        if(name=="落日琥珀"){look.environmentEV=.16f;look.airDensity=.005f;}
        return look;
    }
    public static readonly string[] Kinds={"Exposure","Contrast","Saturation","Split","Lift","Warmth","Cube"};
    public static readonly string[] Labels={"曝光 EV","明暗反差","饱和度","阴影与高光着色","黑位抬升","冷暖平衡","3D LUT"};
}
