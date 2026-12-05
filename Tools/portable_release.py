"""只用非开发版 Player 构建目录生成 Windows 便携包，并核对归档 CRC。"""
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED
import argparse
import os
import shutil
import hashlib
import json
from io import BytesIO

root=Path(__file__).resolve().parents[1]
build=root/'Build'/'Windows'
releases=root/'Releases'
parser=argparse.ArgumentParser()
parser.add_argument('--stamp',required=True)
parser.add_argument('--output-dir',type=Path,default=releases,help='便携包和解压核验目录所在位置')
args=parser.parse_args()
if not args.stamp.replace('-','').isalnum():raise ValueError('版本号需要字母、数字或连字符。')
folder=args.output_dir.resolve()/('导演片场-'+args.stamp)
if folder.exists() or folder.with_suffix('.zip').exists():raise FileExistsError('该版本已存在，请使用新的版本号。')
folder.mkdir(parents=True,exist_ok=False)
for item in build.iterdir():
    if 'DoNotShip' in item.name or 'DontShip' in item.name:continue
    if item.is_dir():shutil.copytree(item,folder/item.name,dirs_exist_ok=True)
    else:shutil.copy2(item,folder/item.name)
notices=folder/'素材和组件来源'
notices.mkdir(exist_ok=True)
for rel in ['Assets/Resources/Cast/CAST-SOURCES.md','Assets/Resources/Cast/LICENSE-KayKit.txt','Assets/Resources/Cast/Source~/MakeHuman-LICENSE.md','Assets/Art/Stage-Credits.txt','Assets/Art/CoastalScanSources.json']:
    shutil.copyfile(root/rel,notices/Path(rel).name)
shutil.copyfile(root/'Tools'/'片场入门.txt',folder/'片场入门.txt')
shutil.copyfile(root/'Tools'/'Guide'/'玩家上手手册.pdf',folder/'玩家上手手册.pdf')
practice=root/'Tools'/'Guide'/'练习作品'
shutil.copytree(practice,folder/'练习作品')
zipfile=folder.with_suffix('.zip')
temporary=zipfile.with_suffix('.zip.tmp')
with ZipFile(temporary,'w',ZIP_DEFLATED,compresslevel=2,allowZip64=True) as archive:
    for file in sorted(folder.rglob('*')):
        if file.is_file():archive.write(file,file.relative_to(folder))
with ZipFile(temporary) as archive:
    failed=archive.testzip()
    if failed:raise OSError('校验出错 '+failed)
    for project in sorted([*practice.glob('*.directorpack'),*practice.glob('*.directorskill')]):
        with archive.open('练习作品/'+project.name) as saved, project.open('rb') as source:
            if hashlib.file_digest(saved,'sha256').digest()!=hashlib.file_digest(source,'sha256').digest():
                raise ValueError('练习作品打包后发生变化 '+project.name)
        with ZipFile(BytesIO(archive.read('练习作品/'+project.name))) as bundle:
            for line in bundle.read('package.sha256').decode('utf-8-sig').splitlines():
                expected, path=line.split('  ',1)
                with bundle.open(path) as member:
                    if hashlib.file_digest(member,'sha256').hexdigest()!=expected:
                        raise ValueError('练习作品附件与清单不符 '+path)
            doc=json.loads(bundle.read('project.director').decode('utf-8-sig'))
            if project.suffix=='.directorskill':
                assert len(doc['combatCues'])==1 and not doc['actors']
            for cue in doc.get('combatCues',[]):
                for key in (cue['sourceClip'],cue['reactionClip']):
                    if key.startswith('bvh:'):bundle.getinfo('Motions/'+key[4:]+'.bvh')
            for actor in doc.get('actors',[]):
                for curve in actor.get('faceCurves',[]):
                    for span in curve['spans']:
                        if span.get('sourceHash'):
                            bundle.getinfo('FaceCapture/'+span['sourceHash']+'.csv')
    streaming='DirectorStudio_Data/StreamingAssets/'
    base=streaming+'Examples/'
    library=streaming+'Locomotion/'
    catalog=json.loads(archive.read(library+'catalog.json'))
    installed={row['asset']:library+row['file'] for row in catalog['motions']}
    for recording in json.loads(archive.read(base+'Motions/paired.json'))['takes']:
        for role in ('a','b'):
            key=recording[role]['asset']
            installed[key]=base+'Motions/'+key.removeprefix('bvh:')+'.bvh'
    archive.getinfo(library+'LICENSE.txt')
    for entry in json.loads(archive.read(base+'Motions/combat.json'))['moves']:
        key=entry['motion']['asset']
        installed[key]=base+'Motions/'+key.removeprefix('bvh:')+'.bvh'
    for key,path in installed.items():
        with archive.open(path) as raw:
            if 'bvh:'+hashlib.file_digest(raw,'sha256').hexdigest()!=key:raise ValueError('安装动捕与清单不符 '+path)
    checked_cast=set()
    for casting in (root/'Assets/StreamingAssets/Casting').iterdir():
        if not casting.is_dir():continue
        name=casting.name
        prefix=streaming+'Casting/'+name+'/'+name
        cfg=json.loads(archive.read(prefix+'.json'))
        with archive.open(prefix+'.glb') as raw:
            if 'castglb:'+hashlib.file_digest(raw,'sha256').hexdigest()!=cfg['asset']:raise ValueError('演员原件与映射不符 '+name)
        archive.getinfo(streaming+'Licenses/'+name+'.txt')
        checked_cast.add('casting:'+name)
    for sample in sorted((root/'Assets/StreamingAssets/Examples').glob('*.director')):
        archive.getinfo(base+sample.name)
        archive.getinfo(base+'Previews/'+sample.stem+'.jpg')
        doc=json.loads(archive.read(base+sample.name).decode('utf-8-sig'))
        for actor in doc['actors']:
            model=actor.get('asset','')
            if model.startswith('casting:') and model not in checked_cast:raise ValueError('工程引用了未安装的演员 '+model)
        for motion in doc.get('importedMotions',[]):
            key=motion['asset'].removeprefix('bvh:')
            if motion['asset'] in installed:continue
            with archive.open(base+'Motions/'+key+'.bvh') as raw:
                if hashlib.file_digest(raw,'sha256').hexdigest()!=key:raise ValueError('动作原件与工程不符 '+sample.name)
    for path in ['DirectorStudio.exe','玩家上手手册.pdf','UnityPlayer.dll','DirectorStudio_Data/Managed/Assembly-CSharp.dll',
                 'DirectorStudio_Data/StreamingAssets/DirectorFiles.exe',
                 'DirectorStudio_Data/StreamingAssets/Denoise/OpenImageDenoise.dll',
                 'DirectorStudio_Data/StreamingAssets/Examples/HarborLetter.director',
                 'DirectorStudio_Data/StreamingAssets/Workflows/reference-softlight.json',
                 'DirectorStudio_Data/StreamingAssets/ModelConversion/DirectorModel.exe',
                 'DirectorStudio_Data/StreamingAssets/Studio/Softboxes.hdr',
                 'DirectorStudio_Data/StreamingAssets/Examples/SoftboxTurntable.director',
                 'DirectorStudio_Data/StreamingAssets/Examples/Previews/RidgeWalk.jpg',
                 'DirectorStudio_Data/StreamingAssets/Examples/ElliePerformance.director',
                 'DirectorStudio_Data/StreamingAssets/Examples/Previews/ElliePerformance.jpg',
                 'DirectorStudio_Data/StreamingAssets/Licenses/ElliePerformance.txt',
                 'DirectorStudio_Data/StreamingAssets/Examples/MandarinLipStudy.director',
                 'DirectorStudio_Data/StreamingAssets/Examples/Media/MandarinThanks.wav',
                 'DirectorStudio_Data/StreamingAssets/Examples/Media/MandarinGoodbye.wav',
                 'DirectorStudio_Data/StreamingAssets/Examples/Previews/MandarinLipStudy.jpg',
                 'DirectorStudio_Data/StreamingAssets/Examples/MotionPartnerRehearsal.director',
                 'DirectorStudio_Data/StreamingAssets/Examples/Previews/MotionPartnerRehearsal.jpg',
                 'DirectorStudio_Data/StreamingAssets/Examples/MotionPartnerContact.director',
                 'DirectorStudio_Data/StreamingAssets/Examples/Previews/MotionPartnerContact.jpg',
                 'DirectorStudio_Data/StreamingAssets/Licenses/MandarinLipStudy.txt',
                 'DirectorStudio_Data/StreamingAssets/Examples/ClothStudy.director',
                 'DirectorStudio_Data/StreamingAssets/Examples/Previews/ClothStudy.jpg',
                 'DirectorStudio_Data/StreamingAssets/LipSync/LICENSE.md',
                 'DirectorStudio_Data/StreamingAssets/LipSync/rhubarb.exe']:
        archive.getinfo(path)
os.replace(temporary,zipfile)
print(zipfile,zipfile.stat().st_size,'sha256',hashlib.file_digest(zipfile.open('rb'),'sha256').hexdigest(),flush=True)
