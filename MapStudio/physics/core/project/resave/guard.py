"""Candidate delta applied only after bridge.install in the private copy."""
from bridge import patch


def protect(src):
    rt = src/'Runtime'
    host = rt/'DirectorApp.cs'
    package = rt/'DirectorApp.Package.cs'
    plain = rt/'ProjectFiles.cs'
    patch(host, 'if (linkedArm!=null||string.IsNullOrEmpty(ProjectPath)) SaveAs(); else SavePath(ProjectPath);',
          '''if(linkedArm!=null){ChoosePackage(false);return;}
        if (string.IsNullOrEmpty(ProjectPath)) SaveAs(); else SavePath(ProjectPath);''')
    patch(package, 'open?"打开可编辑作品包":"打包可编辑作品"',
          '''open?"打开可编辑作品包":linkedArm==null?"打包可编辑作品":
            linkedArm.Matches(Project)?"另存联动作品":"另存普通作品，仅保存原生动作"''')
    patch(host, 'picker.Choose("保存剧情工程",',
          'picker.Choose(linkedArm==null?"保存剧情工程":"另存并切换到普通工程，仅保存原生动作",')
    patch(host, 'ProjectFiles.Save(Project, path, ProjectPath);',
          '''bool createOnly=plain||!File.Exists(path);
            if(!createOnly)RefuseLinkedFile(path,false);
            ProjectFiles.Save(Project, path, ProjectPath, createOnly);''')
    patch(plain, 'void Save(DirectorProject project, string dest, string previous)',
          'void Save(DirectorProject project, string dest, string previous, bool createOnly=false)')
    patch(plain, 'if (File.Exists(dest)) File.Replace(temp, dest, null);',
          'if (!createOnly && File.Exists(dest)) File.Replace(temp, dest, null);')
    patch(package, 'copyingArm=arm!=null&&arm.Matches(Project);',
          '''bool createOnly=arm!=null||!File.Exists(dest);
            if(!createOnly)RefuseLinkedFile(dest,true);
            copyingArm=arm!=null&&arm.Matches(Project);''')
    patch(package, 'ProjectPackage.Pack(root,dest,token,arm!=null);',
          'ProjectPackage.Pack(root,dest,token,createOnly);')
    patch(host, 'var project = ProjectFiles.Read(path);',
          'RefuseLinkedFile(path,false);\n            var project = ProjectFiles.Read(path);')
    patch(host, 'SetProject(project,path);',
          '''var old=Project;string previous=ProjectPath;int frame=Frame,revision=Revision;
            var oldUndo=undo.ToArray();var oldRedo=redo.ToArray();var lastArm=linkedArm;
            bool wasDirty=dirty,pending=draftPending;
            try{SetProject(project,path);}
            catch{
                SetProject(old,previous);linkedArm=lastArm;Seek(frame);
                Revision=revision;dirty=wasDirty;draftPending=pending;
                undo.AddRange(oldUndo);redo.AddRange(oldRedo);throw;
            }''')
    # A previous linked file must remain protected even in a plain session.
    # Inspect just the existing document, never unpack the assets.
    patch(host, 'public void Save()', '''static void RefuseLinkedFile(string path,bool packed)
    {
        using var input=File.OpenRead(path);
        using var archive=packed?new System.IO.Compression.ZipArchive(input,System.IO.Compression.ZipArchiveMode.Read,true):null;
        var entry=archive?.GetEntry(ProjectPackage.Document);
        if(packed&&entry==null)throw new InvalidDataException("请使用新文件名，已有作品无法识别。");
        if((entry?.Length??input.Length)>(256L<<20))throw new InvalidDataException("已有工程过大，请使用新文件名。");
        using var reader=new StreamReader(packed?entry.Open():input);
        const string key="\\"cineArm\\"";
        var chars=new char[8192+key.Length];int keep=0,n;
        while((n=reader.Read(chars,keep,8192))!=0){
            int size=n+keep;
            if(new string(chars,0,size).Contains(key))
                throw new InvalidDataException("请保留原联动作品，从作品包打开或另存到新文件。");
            keep=Math.Min(size,key.Length-1);
            Array.Copy(chars,size-keep,chars,0,keep);
        }
    }

    public void Save()''')
