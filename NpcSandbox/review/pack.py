"""把独立演示、源码和引擎适配打成可复制的压缩包，不打入机器配置。"""
from argparse import ArgumentParser
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED
import os

root = Path(__file__).resolve().parents[1]
parser = ArgumentParser(description=__doc__)
parser.add_argument('destination', nargs='?', type=Path)
mode = parser.add_mutually_exclusive_group()
mode.add_argument('--sdk', action='store_true', help='在完整包旁边同时生成 NpcStage-SDK.zip')
mode.add_argument('--sdk-only', action='store_true', help='只生成 SDK 轻包，destination 为轻包路径')
args = parser.parse_args()
dest = args.destination or root / '.local' / ('NpcStage-SDK.zip' if args.sdk_only else 'NpcStage-0.1.zip')
if args.sdk and dest.name.lower() == 'npcstage-sdk.zip':
    parser.error('完整包与 SDK 轻包的输出路径不能相同')
dest.parent.mkdir(exist_ok=True,parents=True)
items = ['README.md','package.json','package-lock.json','server.mjs','启动沙盒.cmd','.gitignore',
    'node_modules/three/LICENSE','node_modules/three/package.json',
    'node_modules/three/build/three.core.js','node_modules/three/build/three.module.js',
    'node_modules/three/examples/jsm/loaders/GLTFLoader.js',
    'node_modules/three/examples/jsm/geometries/RoundedBoxGeometry.js',
    'node_modules/three/examples/jsm/loaders/BVHLoader.js',
    'node_modules/three/examples/jsm/utils/BufferGeometryUtils.js',
    'node_modules/three/examples/jsm/utils/SkeletonUtils.js',
    'node_modules/mediabunny/LICENSE','node_modules/mediabunny/package.json',
    'node_modules/mediabunny/dist/bundles/mediabunny.min.mjs']
for folder in ['adapters','providers','app','sdk','docs','examples','tests','review']:
    for f in (root/folder).rglob('*'):
        relative=f.relative_to(root)
        if f.is_file() and not {'__pycache__','tmp','node_modules','.local'}.intersection(relative.parts):
            items.append(relative.as_posix())

fight_reels = ['eclipse'+suffix+'.mp4' for suffix in ('','-ai','-wide','-reverse','-spacing')]

def external_reviews(folder):
    # Take the latest review from the configured folder even when repacking
    # an extracted archive. Never include scratch renders or provider logs.
    titles = ['ferry','ferry-ai','ferry-wide','ferry-reverse','ferry-spacing',
              'storm','afterbell','pickup','storm-wide','storm-reverse','storm-spacing']
    names = fight_reels + ['eclipse-branch.mp4','eclipse-branch-wide.mp4','eclipse-miss.npc.json'] + [title+'.mp4' for title in titles]
    names += ['final-ferry/checks.json','final-ferry/playback.json','final-ferry/four-ui.json',
              'events/compare.mp4','events/reports.json','rehearse.json','checkout.json',
              'playback.json','final-storm/checks.json','final-afterbell/checks.json']
    names += [p.relative_to(folder).as_posix() for p in folder.glob('final-eclipse/*.json')]
    return {'review/'+name:folder/name for name in names if (folder/name).is_file()}

def verify(path):
    with ZipFile(path) as z:
        bad=z.testzip()
        if bad is not None:
            raise ValueError('压缩包校验失败 '+bad)
        print(path,len(z.namelist()),path.stat().st_size)

if not args.sdk_only:
    files = {name:root/name for name in items}
    if os.getenv('NPC_REELS'):
        files.update(external_reviews(Path(os.environ['NPC_REELS'])))
        absent = [name for name in fight_reels if 'review/'+name not in files]
        if not any(name.startswith('review/final-eclipse/') and name.endswith('.json') for name in files):
            absent.append('final-eclipse/*.json')
        if absent:
            print('未找到以下战斗审片素材，本次跳过', *absent)
    with ZipFile(dest,'w',compression=ZIP_DEFLATED,compresslevel=4) as z:
        for name,src in sorted(files.items()):
            z.write(src,'NpcSandbox/'+name)
    verify(dest)

if args.sdk or args.sdk_only:
    sdk_dest=dest if args.sdk_only else dest.with_name('NpcStage-SDK.zip')
    # The other test suites render the Three.js scene or load character assets.
    suites = ['audio','catalog','cinema','core','director','fight-plan','formations',
              'group-writing','kinetics','performance','rain-audio','readback','score','voice','writer']
    extras = {'docs/SDK.md','docs/Install.md','app/audio.mjs','app/score.mjs','review/check-standalone.mjs',
              'review/events.mjs','review/skill-audit.md','review/kinetics.md'}
    extras.update('tests/'+suite+'.test.mjs' for suite in suites)
    with ZipFile(sdk_dest,'w',compression=ZIP_DEFLATED,compresslevel=8) as z:
        for name in sorted(items):
            if name.startswith(('adapters/','sdk/','providers/','examples/')) or name in extras:
                z.write(root/name,'NpcSandbox/'+name)
        z.writestr('NpcSandbox/README.md',"""# 月桥 · 引擎接入包

先打开四人战斗[《破阵》](examples/eclipse.take.json)，再对照[分镜设定](examples/eclipse.json)。
同目录下的 `eclipse-ai.take.json` 是自由编排的《夺擂》。
设定 `genre` 为 `fantasy`，用 `team` 分成两方，`wardBy` 填同队护阵者的 ID。
在 `directions` 按从 1 起的镜号指定技能的 `result`（未定、落空、格挡或命中）、
`leap`（跃起）、`down`（命中后倒下）和 `side`（动作侧向 1 或 −1）。

把 [Unity 包](adapters/Unity/README.md) 或 [UE 插件](adapters/Unreal/NpcStage/README.md) 放入项目。
按演员 ID 绑定角色和声线，按动作或技能 ID 选择动画。作品自带对白 PCM。两个适配器均可播放对白并发送动作事件。
Unity 的 NpcAnimator 能映射普通动作，UE 通过 On Cue 接入动画。宿主负责实际技能判定、走位、镜头和特效。
完整工作台提供 WebGL 场景、角色、运镜和成片。对话示例见[四人群戏](examples/ferry.take.json)。

阅读 [SDK 说明](docs/SDK.md) 了解阵营、护阵、腾空、格挡与命中回传。
在本目录用 Node.js 22.16 或更新版运行以下命令，无需 npm install。
第一条逐帧核对战斗调度和语音长度，不打开画面或扬声器。Windows 配音测试使用本机中文语音。

```powershell
node review/check-standalone.mjs
node examples/engine.mjs
node review/events.mjs
node --test tests/*.test.mjs
```

仅接入播放器时无需模型、Node 或在线服务。providers 目录供接入自己的创作服务时参考。
""")
    verify(sdk_dest)
