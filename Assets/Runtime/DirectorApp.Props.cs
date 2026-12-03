using System;
using System.IO;
using UnityEngine;

public sealed partial class DirectorApp
{
    public void PickProp(Action<StageProp> inserted)
    {
        if(picker.Open || Exporting || Tracing)return;
        Run(()=>picker.Choose("导入道具模型","GLB 静态模型","glb",false,WorkingDirectory(),"",file=>{
            string asset=PropGlb.Import(file);
            var prop=new StageProp{id=DirectorProject.Id(),asset=asset,name=Path.GetFileNameWithoutExtension(file)};
            Edit("导入道具模型",()=>Project.props.Add(prop));
            inserted(prop);
        }));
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