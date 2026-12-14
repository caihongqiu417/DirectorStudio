"""No Unity process. Build and exercise SaveGuard in a fresh offline .NET project."""
from pathlib import Path
import argparse
import ast
import hashlib
import json
import os
import subprocess
import tempfile
import zipfile
from xml.sax.saxutils import escape

from integrate import SOURCE, adapt

HERE=SOURCE.parent
BASE=Path.home()/'Documents/ZaojingReview/CinePhysics-1213/core/project'
DOC='project.director'
PRE='{"version":1,"fps":24,"duration":52,"stage":{},"shots":[],"actors":[],"props":[],"dialogue":[]'
GOOD=PRE+'}'


def require(value,detail):
    if not value:
        raise ValueError(detail)


def legacy_block():
    tree=ast.parse((HERE.parent/'resave/guard.py').read_text('utf8'))
    return next(node.value for node in ast.walk(tree) if isinstance(node,ast.Constant) and
                isinstance(node.value,str) and node.value.startswith('static void RefuseLinkedFile('))


def samples(job,base):
    rows=[]
    def add(name,path,ok,marker='-'):
        require(path.is_file(),path)
        rows.append((name,str(path),'yes' if ok else 'no',marker))

    def plain(name,text,ok,marker='-',encoding='utf8'):
        file=job/(name+'.director')
        file.write_bytes(text.encode(encoding) if isinstance(text,str) else text)
        add(name,file,ok,marker)

    def pack(name,text,ok,extra=(),key=DOC,manifest='yes'):
        file=job/(name+'.directorpack')
        files=[(key,text.encode() if isinstance(text,str) else text),*extra]
        with zipfile.ZipFile(file,'x',compression=zipfile.ZIP_DEFLATED) as z:
            for path,data in files:
                z.writestr(path,data)
            if manifest!='none':
                digest=''.join(hashlib.sha256(data).hexdigest()+'  '+path+'\n' for path,data in files)
                if manifest=='doc':digest='x'+digest[1:]
                if manifest=='asset':
                    start=digest.index('\n')+1
                    digest=digest[:start]+'x'+digest[start+1:]
                if manifest=='incomplete':digest=digest.splitlines()[0]+'\n'
                if manifest=='repeat':digest+=digest
                z.writestr('package.sha256',digest)
        add(name,file,ok)

    ordinary={
        'plain':GOOD,
        'title':PRE+',"title":"cineArm"}',
        'nested':PRE+',"note":{"cineArm":true},"list":[{"cineArm":null}]}',
        'escaped-text':PRE+r',"title":"a \"cineArm\": { \\\\ } 中文 \ud83d\ude00"}',
        'array-value':PRE+',"words":["cineArm",{"data":["cineArm"]},-0.10e+02,true,null]}',
        'similar':PRE+r',"CineArm":{},"cineArm ":null,"\\u0063ineArm":3}',
        'wide':PRE+',"title":"'+('字'*11000)+'","nested":{"cineArm":1}}'
    }
    linked={
        'end':PRE+',"cineArm":{}}',
        'escaped':PRE+r',"\u0063ine\u0041rm":null}',
        'all-escaped':PRE+r',"\u0063\u0069\u006e\u0065\u0041\u0072\u006d":false}',
        'first':'{"cineArm" : 0,'+GOOD[1:],
        'middle':PRE+',"cineArm"\r\n : [null],"note":"结构变化"}',
        'unicode-tail':PRE+',"note":"风雨","cineA\\u0072m":{"schema":"future"}}'
    }
    for expected,group in [(True,ordinary),(False,linked)]:
        for name,text in group.items():
            plain(name,text,expected,'plain' if expected else 'linked')
            pack('zip-'+name,text,expected)
    for pos in range(8188,8200):
        head=PRE+',"note":"'
        text=head+'x'*(pos-len(head)-3)+'","'+r'ci\u006eeArm":1}'
        plain('boundary-'+str(pos),text,False,'linked')
    for enc,bom in [('utf-8',b'\xef\xbb\xbf'),('utf-16-le',b'\xff\xfe'),('utf-16-be',b'\xfe\xff'),
                    ('utf-32-le',b'\xff\xfe\x00\x00'),('utf-32-be',b'\x00\x00\xfe\xff')]:
        for name,text,ok in [('text',ordinary['title'],True),('track',linked['escaped'],False)]:
            plain(enc+'-'+name,bom+text.encode(enc),ok,'plain' if ok else 'linked')
        plain(enc+'-truncated',bom+GOOD.encode(enc)+b'\xe0',False)
    damaged={
        'empty':'','not-project':'{}','not-object':'[]','bad-version':GOOD.replace('"version":1','"version":2'),
        'double-key':PRE+r',"other":0,"\u006fther":1}',
        'ambiguous':PRE+r',"cineArm":0,"\u0063ineArm":null}',
        'bad-string':PRE+r',"note":"\q"}','bad-unicode':PRE+r',"note":"\uD800x"}',
        'bad-key':PRE+r',"\u006GineArm":0}','bad-number':PRE+',"number":01}',
        'bad-array':PRE+',"note":[true,]}','trailing':GOOD+'{}',
        'deep':PRE+',"note":'+'['*160+'1'+']'*160+'}',
        'cut':PRE+',"note":','control':PRE+',"note":"\t"}','invalid-byte':GOOD.encode()+b'\xff',
        'bad-decoder':PRE.encode()+b',"note":"\xc0\x81"}'
    }
    for name,text in damaged.items():
        plain(name,text,False)
    pack('missing',GOOD,False,key='sub/project.director')
    pack('legacy',GOOD,True,manifest='none')
    pack('duplicate',GOOD,False,extra=[('PROJECT.DIRECTOR',linked['end'].encode())])
    pack('bad-doc-digest',GOOD,False,manifest='doc')
    pack('repeated-line',GOOD,False,manifest='repeat')
    pack('invalid-document',damaged['bad-array'],False)
    pack('parent-alias',GOOD,False,extra=[('../project.director',b'bad')])
    pack('shadow-doc',GOOD,False,extra=[('backup/project.director',linked['end'].encode())])
    if base:pack('invalid-name',GOOD,False,extra=[('Models/not-a-digest.glb',b'unknown')])
    pack('missing-asset',GOOD,False,extra=[('Media/../sound.wav',b'bad')])
    pack('nested-arm',ordinary['nested'],True,extra=[('Credits/readme.txt',b'cineArm')])
    for mode in ['yes','asset','incomplete']:
        pack('assets-'+mode,GOOD,mode=='yes',extra=[('Credits/readme.txt',b'credit')],manifest=mode)
    bad=job/'cut.directorpack'
    bad.write_bytes((job/'zip-plain.directorpack').read_bytes()[:-15])
    add('truncated-zip',bad,False)
    if base:
        for i in ('0','1'):
            add('plain-doc-'+i,base/f'resave/guard-z5t1nrp9/{i}-saveas.director',True,'plain')
            add('edited-'+i,base/f'resave/guard-z5t1nrp9/{i}-edited.directorpack',True)
            add('native-'+i,base/f'angle/check-23/{i}.directorpack',True)
            for version in ['linked','ease']:
                add(version+'-'+i,base/f'kit-64MRnV/review/{version}/{i}.directorpack',False)
            for kind in ['actor','hash','drift','axis','base','order','tick','manifest']:
                add(kind+'-'+i,base/f'bundle/sample-OZt5dh/{i}-{kind}.directorpack',False)
    (job/'cases.tsv').write_text(''.join('\t'.join(row)+'\n' for row in rows),'utf8')
    return rows


def run(base,real):
    area=base/'saveguard'
    area.mkdir(exist_ok=True)
    job=Path(tempfile.mkdtemp(dir=area,prefix='check-'))
    print(job,flush=True)
    for key,name in [('TEMP','tmp'),('TMP','tmp'),('MAP_DIST','dist'),('DOTNET_CLI_HOME','home'),
                     ('NUGET_PACKAGES','nuget'),('LOCALAPPDATA','local'),('APPDATA','app')]:
        (job/name).mkdir(exist_ok=True)
        os.environ[key]=str(job/name)
    os.environ.update(DOTNET_CLI_TELEMETRY_OPTOUT='1',DOTNET_NOLOGO='1',DOTNET_PROCESSOR_COUNT='1',
                      DOTNET_CLI_WORKLOAD_UPDATE_NOTIFY_DISABLE='1',MSBUILDDISABLENODEREUSE='1')
    def invoke(*args):
        command=subprocess.run(args,cwd=job,capture_output=True,encoding='utf8',errors='replace',timeout=180,
                               creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0))
        require(command.returncode==0,command.stdout[-2400:]+command.stderr[-1200:])
        return command.stdout
    sdk=invoke('dotnet','--list-sdks').strip().splitlines()[-1]
    version=sdk.split()[0]
    csc=Path(sdk.split('[',1)[1][:-1])/version/'Roslyn/bincore/csc.dll'
    target='net'+version.split('.')[0]+'.0'
    old=legacy_block()
    new,reader=adapt(old,(HERE.parent/'bundle/LinkedArm.cs').read_text('utf8'))
    require('RequireOrdinary' in new and '.Contains(key)' not in new and 'Require(i>=0);' in reader and
            'HasTopLevelArm' in reader,'Adapter')
    # Reuse only the host's small static name check, no Unity assembly or asset.
    names='internal static void CheckName(string name){}'
    if real:
        package=(HERE.parents[4]/'Assets/Runtime/ProjectPackage.cs').read_text('utf8')
        names=package[package.index('    internal static void CheckName('):package.index('    static long Limit(')]
    stub=('using System;using System.IO;using System.Linq;static class ProjectPackage{'
          'public const string Document="project.director",Manifest="package.sha256",Readme="作品说明.txt";\n'
          +names+'}\n')
    body=old[:old.index('    public void Save()')]
    (job/'Older.cs').write_text(stub+'static class Older{\n'+body+
        'public static void Check(string path,bool packed)=>RefuseLinkedFile(path,packed);\n}'+
        'static class Current{\n'+new[:new.index('    public void Save()')]+
        'public static void Check(string path,bool packed)=>RefuseLinkedFile(path,packed);\n}','utf8')
    (job/'NuGet.Config').write_text('<configuration><packageSources><clear/></packageSources></configuration>','utf8')
    project='<Project Sdk="Microsoft.NET.Sdk"><PropertyGroup><OutputType>Exe</OutputType>'+\
        f'<TargetFramework>{target}</TargetFramework><LangVersion>9.0</LangVersion>'+\
        '<UseAppHost>false</UseAppHost><UseSharedCompilation>false</UseSharedCompilation></PropertyGroup><ItemGroup>'+\
        ''.join(f'<Compile Include="{escape(str(p))}"/>' for p in [SOURCE,HERE/'Check.cs'])+'</ItemGroup></Project>'
    (job/'Test.csproj').write_text(project,'utf8')
    invoke('dotnet','build','Test.csproj','-c','Release','--nologo','--configfile','NuGet.Config')
    if real:
        managed=base/'combined/private-wapinqvd/player/DirectorStudio_Data/Managed'
        refs=['mscorlib','netstandard','System','System.Core','System.IO.Compression','System.IO.Compression.FileSystem']
        invoke('dotnet',str(csc),'-noconfig','-nostdlib+','-langversion:9','-nologo','-parallel-','-target:library',
               '-out:guard.dll',*['-r:'+str(managed/(v+'.dll')) for v in refs],str(SOURCE))
    expected=samples(job,base if real else None)
    result=invoke('dotnet',str(job/f'bin/Release/{target}/Test.dll'))
    items=[]
    for row in result.splitlines():
        name,prior,actual,parsed,ms=row.split('\t')
        items.append(dict(name=name,oldAllowed=prior=='True',allowed=actual=='True',parserOK=parsed=='True',ms=int(ms)))
    require(len(expected)==len(items),'Incomplete tests')
    report=dict(sdk=version,unityProfileCompiled=real,hostPathCheck=real,count=len(items),
                accepted=sum(x['allowed'] for x in items),protected=sum(not x['allowed'] for x in items),
                previousFalseRejects=sum(x['allowed'] and not x['oldAllowed'] for x in items),
                previousFalseAllows=sum(not x['allowed'] and x['oldAllowed'] for x in items),
                source=hashlib.sha256(SOURCE.read_bytes()).hexdigest())
    print(report)
    (job/'result.json').write_text(json.dumps(dict(**report,rows=items),indent=2),'utf8')


if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('--root',type=Path,default=BASE)
    parser.add_argument('--local',action='store_true',help='Also test existing packages and compile against Player BCL references')
    options=parser.parse_args()
    run(options.root.resolve(),options.local)
