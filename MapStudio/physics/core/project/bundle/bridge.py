"""Install only into a caller-provided, fresh private Player source copy."""
from pathlib import Path
import re

def patch(file,old,new):
    src=file.read_text('utf8')
    if src.count(old)!=1:raise ValueError(f'Unexpected source in {file.name}: {old}')
    file.write_text(src.replace(old,new),'utf8')

def install(sources,approved):
    if sources.resolve().name!='sources' or not (sources.parent/'player'/'DirectorStudio.exe').is_file():
        raise ValueError('Expected sources beside an isolated test Player')
    rules=[]
    for entry in approved:
        m,t,out=(entry[name] for name in ['manifest','track','linked'])
        if not all(re.fullmatch('[a-f0-9]{64}',value) for value in (m,t,out)):raise ValueError('Digest')
        rules.append(f'if(m=="{m}"&&t=="{t}")return "{out}";')
    if not rules:raise ValueError('Provide locally approved review records')
    runtime=sources/'Runtime'
    host=runtime/'DirectorApp.cs'
    package=runtime/'DirectorApp.Package.cs'
    target=sources/'LinkedArm.cs'
    if target.exists():raise FileExistsError(target)
    edits={}
    def patch(file,old,new):
        src=edits[file] if file in edits else file.read_text('utf8')
        if src.count(old)!=1:raise ValueError(f'Unexpected source in {file.name}: {old}')
        edits[file]=src.replace(old,new)
    patch(host,'Stage.Evaluate(doc,frame,scenery.PropTransform,scenery.TryGetContactAnchor);',
        '''Stage.Evaluate(doc,frame,scenery.PropTransform,scenery.TryGetContactAnchor,
            linkedArm==null?null:(Action)(()=>EvaluateLinkedArm(doc,frame)));''')
    contact=runtime/'StagePlayback.Contact.cs'
    for method in ['public void Evaluate','void EvaluateContacts']:
        head=method+'(DirectorProject project,int frame,Func<string,Transform> propRoot,ContactAnchorResolver anchor'
        patch(contact,head+')',head+',Action afterContact=null)')
    patch(contact,'EvaluateContacts(project,frame,propRoot,anchor);','EvaluateContacts(project,frame,propRoot,anchor,afterContact);')
    patch(contact,'ApplyJointShapes(project);','afterContact?.Invoke();ApplyJointShapes(project);')
    patch(host,'Project=project; ProjectPath=path; Frame=0;','linkedArm=null;Project=project; ProjectPath=path; Frame=0;')
    patch(host,'ProjectFiles.Save(Project, path, ProjectPath);','''if(!string.Equals(Path.GetExtension(path),".director",StringComparison.OrdinalIgnoreCase))
                throw new InvalidDataException("请用 .director 另存剧情工程。");
            bool plain=linkedArm!=null;
            if(plain&&File.Exists(path))throw new InvalidDataException("请另存到新文件，保留原联动作品。普通工程只保存原生动作。");
            ProjectFiles.Save(Project, path, ProjectPath);
            if(plain)linkedArm=null;''')
    patch(host,'Status = "已保存　"+Path.GetFileName(path);','''if(plain)Evaluate();
            Status = "已保存　"+Path.GetFileName(path)+(plain?" · 已切换到普通工程，联动原件未改。":"");''')
    patch(host,'if (string.IsNullOrEmpty(ProjectPath)) SaveAs();','if (linkedArm!=null||string.IsNullOrEmpty(ProjectPath)) SaveAs();')
    patch(package,'packageTask=Task.Run(()=>ProjectPackage.Unpack(path,dir,token));','''openingFile=Path.GetFullPath(path);
        packageTask=Task.Run(()=>ProjectPackage.Unpack(path,dir,token));''')
    patch(package,'var doc=ProjectPackage.OpenLocal(result);','''var doc=ProjectPackage.OpenLocal(result);
            var incoming=LinkedArm.Read(result,doc,openingFile);
            var lastArm=linkedArm;''')
    patch(package,'try{SetProject(doc,result);}','''try{
                SetProject(doc,result);
                linkedArm=incoming;
                if(incoming!=null){incoming.Bind(doc);Evaluate();}
            }''')
    patch(package,'SetProject(old,previous);Seek(frame);','SetProject(old,previous);linkedArm=lastArm;Seek(frame);')
    patch(package,'extraction=null;Status="已在独立目录打开　"+Project.title;',
        '''extraction=null;Status="已在独立目录打开　"+Project.title+
                (incoming!=null?" · 含手臂轨道，修改后暂停。原样打包可保留轨道，改动版只保存普通动作。":"");''')
    patch(package,'string root=ProjectPackage.Stage(Project,ProjectPath);','''var arm=linkedArm;
            if(arm!=null&&File.Exists(dest))throw new InvalidDataException("请换一个新文件名，保留原联动作品。");
            copyingArm=arm!=null&&arm.Matches(Project);
            if(copyingArm){
                packageCancel=new CancellationTokenSource();var copyToken=packageCancel.Token;
                packageOwner=Project;openingPackage=false;Status="正在另存联动作品…";
                packageTask=Task.Run(()=>arm.CopyUnchanged(dest,copyToken));return;
            }
            string root=ProjectPackage.Stage(Project,ProjectPath);''')
    patch(package,'ProjectPackage.Pack(root,dest,token);','ProjectPackage.Pack(root,dest,token,arm!=null);')
    io=runtime/'ProjectPackage.cs'
    patch(io,'void Pack(string root,string dest,CancellationToken cancel)','void Pack(string root,string dest,CancellationToken cancel,bool newFileOnly=false)')
    patch(io,'if(File.Exists(dest))File.Replace(temp,dest,null);','if(!newFileOnly&&File.Exists(dest))File.Replace(temp,dest,null);')
    patch(package,'Status="已打包可编辑作品　"+Path.GetFileName(result);',
        '''Status=copyingArm?"已另存联动作品　"+Path.GetFileName(result):"已打包可编辑作品　"+Path.GetFileName(result)+
                (linkedArm!=null&&linkedArm.path==ProjectPath?" · 只保存普通动作，请保留原来的联动作品。":"");''')
    master=runtime/'MasterSequence.cs'
    patch(runtime/'DirectorApp.Master.cs','MovieSamples,PathBounces,useDenoise);',
        'MovieSamples,PathBounces,useDenoise,LinkedSnapshot(snapshot));')
    for method in ['internal static MasterSequence Open','MasterSequence']:
        head=method+'(string folder,DirectorProject doc,string source,DirectorAudio mixer,int width,int height,int spp,int bounces,bool denoise'
        patch(master,head+')',head+',string track)')
    patch(master,'new MasterSequence(folder,doc,source,mixer,width,height,spp,bounces,denoise);',
        'new MasterSequence(folder,doc,source,mixer,width,height,spp,bounces,denoise,track);')
    patch(master,'projectSha256=Hash(Utf8.GetBytes(JsonUtility.ToJson(doc)))',
        'projectSha256=Hash(Utf8.GetBytes(JsonUtility.ToJson(doc)+track))')
    code=Path(__file__).with_name('LinkedArm.cs').read_text('utf8')
    code+='\ninternal static class ApprovedArm {internal static string Find(string m,string t){\n'
    code+='\n'.join(rules)+'\nreturn null;}}\n'
    target.write_text(code,'utf8')
    for file,code in edits.items():file.write_text(code,'utf8')
    return target
