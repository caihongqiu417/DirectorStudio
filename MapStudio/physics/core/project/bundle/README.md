# 一份导演作品里保留肘部和手指

先打开本机 `~/Documents/ZaojingReview/CinePhysics-1213/core/project/kit-tvF6bu/review/index.html`。下载“单文件联动作品”，从同页进入工作台并打开它。第 24 帧看递出者肘部，第 36 帧看松指。用普通版做对照时，先打开对应落地作品，再选“交接时稳住肘部，松手时放开手指”。预览通过后确认，点“另存联动作品”。撤销、重做也要看过预览再确认。重新打开文件会重新开始编辑记录。

**共享工程和已安装的播放器没有更新。** 本次使用独立编译的 CPU 播放器。普通版播放器仍能打开作品，只会显示原生表演，在里面打包会去掉手臂轨道。请保留联动原件。[普通播放器复核](../compatibility/README.md)

## 接入

工作台使用经实采的镜头库。既有轨道的世界坐标沿用播放器坐标，位置单位为米。时刻从零开始，按作品帧率。肩、肘和腕是世界四元数，指节是相对父骨的局部四元数，分量顺序均为 x、y、z、w。引擎无关的求解接口见 [combined](../combined/README.md)。

```js
import {saveLinkedPackage,fromPackage} from '../browser.mjs'
import {renderStage} from '../landing/runtime.mjs'

// confirmed 来自确认后的编辑会话，R 是已初始化的 Rapier。
const data=await saveLinkedPackage(confirmed,await renderStage(confirmed,R))
const loaded=await fromPackage(data,'copy.directorpack',measuredLibrary)
const cache=await renderStage(loaded.source,R)
loaded.validate(cache)
// 检查成功后才能替换当前编辑会话。
```

`project.director` 末尾增加显式字段 `cineArm`，保存 `cine/linked-arm@1`、普通版本清单摘要、轨道摘要和 `cine/arm-track@1`。整个文档写回作品清单。拆分时重建和比对普通包、原清单、轨道、实采手势与落地轨迹。压缩包中的模型和作者说明不变。轨道上限 2 MiB。普通打包、单独轨道和试拍记录仍可分别导出。

[bridge.py](bridge.py) 的 `install(sources, approved)` 在私有播放器源码副本中插入 [LinkedArm.cs](LinkedArm.cs)。编译时把工作台校验过的本地记录当作只读目录，按作品清单和轨道的 SHA-256 成对匹配。目录由可信的实采镜头库生成，不能从待打开的外部包自报。目录只包含摘要，不能生成新动作。要接新镜头，先重新采样并复核，随后重建目录。主程序通过 `OpenPackagePath` 打开一个文件，无需在旁边放 JSON。最后一次接触求解完成后应用，先核对实测手臂或全部指骨的原始姿势，再计算关节形变和装备。握持时保留腕位与掌向，松手才写手指。手指沿用原生下次采样前的恢复流程。

正常编辑、拖动或改名导致工程序列化内容改变时，联动暂停。撤销到同版后恢复。改动后的普通打包不保留联动，需重新实采。未改动时“打包”会复制经核对的原联动文件，原件不可用或内容变化会拒绝操作。目标必须使用新文件名。另存普通 .director 会切换到普通工程。影片与母版的同版快照使用同样的手臂采样。母版校验包含轨道摘要。

## 实测与复现

从 `MapStudio/physics` 运行。以下使用已有的本地实采数据与隔离编译环境。目录名是本次记录，其他机器需要自己的镜头、采样和 Unity 编译环境。仓库内的空工程测试不依赖录屏、演员或 Unity。

```powershell
node --test core/project/bundle/archive.test.mjs
$p="$HOME/Documents/ZaojingReview/CinePhysics-1213/core/project"
node --single-threaded core/project/bundle/probe.mjs "$p/combined/library-nkN5eD" "$p/combined/check-16" "$p/bundle"
python -B core/project/bundle/player.py verify run-v6nrhjx6
$env:APPROVED_ARM_RUN="sample-OZt5dh"
python -B core/project/bundle/player.py sample-OZt5dh
node core/project/kit/build.mjs "$p/.." --bundled
node core/project/kit/check.mjs "$p/kit-tvF6bu" --bundled
```

- `project/bundle/check-20` 来自工作台实点确认、撤销、重做、另存、打开联动和再导出。两份作品与普通包、配套轨道字节往返一致。错用普通版缓存或删除松手帧演员会被拦截。
- `project/bundle/sample-OZt5dh` 有两份经校验的联动包和 16 个损坏或错配样本。工作台与接入后播放器均拒绝这 16 个样本。校验包括重算清单后更改原作、演员、指节顺序、四元数和最后一个指节的参考姿势。
- `project/bundle/run-v6nrhjx6/verified.json` 对应 `host-sk59cw82`。两份各 52 帧、24 fps。正序和倒序复核四手与道具的最终蒙皮摘要及关节，逐帧等于此前单独载入轨道的实测。原样另存前后包摘要完全相同。两份的打开、改名、撤销、重做、恢复、影片与母版快照、返回编辑共 160 个骨骼取样，含另存重开后的重复核对。拒绝直接覆盖源包和展开后的工程。77.81 秒含模型读取、正反向蒙皮导出、历史和错误案例，不能据此推算交互帧率。
- `project/kit-tvF6bu` 保留原速对照、工作台和可编辑作品。画面来自同版本播放器实测重绘。没有用图形设备输出最终影片、核对渲染通道或测试实际母版断点续算。改动后另存普通版的完整素材打包仍需独立验收。

仍有两处明显限制。罗盘第 24 帧腕弯 85.59°，杯子 73.02°。当前只对实测骨架和交接生效，未覆盖左手、多人连续递交和任意导入角色。
