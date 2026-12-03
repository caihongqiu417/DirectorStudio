using System;
using System.IO;
using UnityEngine;

public sealed partial class DirectorApp
{
    public void PickProp(Action<StageProp> inserted)
    {
        ChooseModel("导入道具模型", result=>{
            string asset=PropGlb.Import(result.glbPath);
            var prop=new StageProp{id=DirectorProject.Id(),asset=asset,name=Path.GetFileNameWithoutExtension(result.sourceName)};
            Edit("导入道具模型",()=>Project.props.Add(prop));
            inserted(prop);
        });
    }

    public bool PropBounds(string id,out Bounds bounds)
    {
        var root=scenery.PropTransform(id);bounds=default;
        if(root==null)return false;
        bool found=false;
        foreach(var renderer in root.GetComponentsInChildren<Renderer>())
        {
            if(!renderer.enabled)continue;
            if(found)bounds.Encapsulate(renderer.bounds);else{bounds=renderer.bounds;found=true;}
        }
        return found;
    }
}