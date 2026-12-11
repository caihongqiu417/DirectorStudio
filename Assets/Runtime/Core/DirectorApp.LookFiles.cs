using System;
using System.IO;

public sealed partial class DirectorApp
{
    public void WriteLook(FilmLook look)
    {
        if(picker.Open || look==null)return;
        Run(()=>picker.Choose("保存可复用的风格包","片场风格","filmlook",true,WorkingDirectory(),"片场风格.filmlook",file=>{
            FilmLookFile.Save(file,look,ProjectPath);
            LookMessage="风格包已保存";
        }));
    }

    public void ReadLook(LookScope scope)
    {
        if(picker.Open)return;
        Run(()=>picker.Choose("读取风格包","片场风格","filmlook",false,WorkingDirectory(),"",file=>{
            var incoming=FilmLookFile.Read(file);
            Edit("读取风格包",()=>SetScopeLook(scope,incoming));
            ReadLookImage(incoming);LookMessage="已采用 "+incoming.name;
        }));
    }

    public void PickCube(FilmLook look,LookNode previous=null)
    {
        if(picker.Open||look==null)return;
        Run(()=>picker.Choose("导入显示空间 3D LUT","3D Lookup Table","cube",false,WorkingDirectory(),"",file=>{
            if(previous==null&&look.nodes.Count>=16)throw new InvalidOperationException("画风最多可添加 16 个节点。");
            string key=FilmCube.Store(FilmCube.ReadFile(file));
            string name=Path.GetFileNameWithoutExtension(file);
            Edit("导入 3D LUT",()=>{
                var node=previous??new LookNode("Cube",1);
                node.cube=key;node.cubeName=name;
                if(previous==null)look.nodes.Add(node);
            });
            LookMessage="已导入 "+name+" · SDR / sRGB";
        }));
    }
}
