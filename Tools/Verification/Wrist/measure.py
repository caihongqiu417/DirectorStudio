"""从正式 Player 保存的工程和窗口实拍回读手腕键。"""
from pathlib import Path
import hashlib,json,sys
from PIL import Image,ImageChops,ImageStat
here=Path(__file__).resolve().parents[3]
scratch=Path(sys.argv[1]);evidence=Path(sys.argv[2]) if len(sys.argv)>2 else here/'Evidence/Wrist'
def doc(name):return json.loads((scratch/(name+'快照.director')).read_text(encoding='utf-8-sig'))
def sha(path):return hashlib.sha256(path.read_bytes()).hexdigest()
def diff(a,b,box):
    crop=lambda path:Image.open(path).convert('RGB').crop(box)
    return ImageStat.Stat(ImageChops.difference(crop(a),crop(b))).mean
def pose(d):return d['actors'][0]['poses']
written,undo,cancel,redo=map(doc,['写入','撤销','取消','重做'])
track=pose(written);assert len(track)==1 and pose(undo)==pose(cancel)==[] and track==pose(redo)
assert track[0]['start']==20 and track[0]['fadeIn']==4 and track[0]['hold']==1 and track[0]['fadeOut']==4 and track[0]['weight']==1
assert [k['joint'] for k in track[0]['joints']]==['RightUpperArm','RightForearm']
src=written['actors'][0]['asset'];assert src.startswith('castglb:');model=scratch/'source/Models'/(src.split(':')[1]+'.glb')
assert sha(model)==src.split(':')[1]
image=evidence/'正式窗口-已写入.png';active=(448,145,646,278);other=(760,215,935,287)
opposite=diff(image,scratch/'undo.png',other);displaced=diff(image,scratch/'undo.png',active)
reopened=diff(image,scratch/'reopen24.png',active);back=diff(image,scratch/'rewind24.png',active)
outside=diff(scratch/'undo.png',scratch/'outside40.png',active)
assert max(opposite)==0 and max(reopened)==0 and max(back)==0 and max(displaced)>3 and max(outside)<.001
comparison={'RGB8MeanAbsolutePerChannel':{'leftArmVsUndo':opposite,'rightArmVsUndo':displaced,'reopenVsSavedAt24':reopened,'backFrom40To24VsSavedAt24':back,'outsideEnvelopeAt40VsUndo':outside},
            'leftArmCrop':other,'rightArmCrop':active,'units':'屏幕客户区物理像素，RGB8 平均绝对差；并非骨骼毫米测量'}
result={'result':'PASS','entry':'演员 → 姿势 → 在视口摆手腕','method':'正式 Windows Unity 6000.2.6f2 D3D11 客户端；向指定 HWND 发送鼠标移动、按下、拖动及抬起。与右侧界面及保存的 .director 交叉核对。','clientPixels':[1440,900],'fps':24,'peakFrame':24,'source':{'name':'pixiv Sakurada Fumiriya','originalSource':'https://vroid.pixiv.help/hc/en-us/articles/360014788554-Sakurada-Fumiriya','license':'CC0','importedActorId':src,'modelBytes':model.stat().st_size,'sha256':sha(model)},
'input':{'side':'Right','wristDragPixels':[[500,253],[594,199]],'depthCm':-5,'elbowSwivelDegrees':15},'visibleTargetErrorCm':0.0,'displayPrecisionCm':0.1,'savedPose':track[0],'keyCounts':{'write':len(track),'undo':0,'cancelUnreachable':0,'redo':len(pose(redo))},'unreachable':{'dragPixels':[[500,253],[323,151]],'displayedErrorCm':63.3,'writeControlVisible':False},'activeContact':{'sameRightHandRefused':True,'oppositeLeftHandHandleVisible':True},'pixelChecks':comparison,'images':{p.name:sha(p) for p in evidence.glob('正式窗口-*.png')},'sampleFolder':str(scratch),'scope':'该例验证真实外部 VRM 的上臂、前臂、腕骨层级。两键只在峰值对齐；其他帧按原动作和普通姿势包络回放，不是持续世界空间腕部约束。'}
(evidence/'正式窗口验收.json').write_text(json.dumps(result,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
print(result['result'],comparison)
