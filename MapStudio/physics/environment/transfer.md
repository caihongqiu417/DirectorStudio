# 接触材料转移

演员与道具经过某种材料后，后续落点会留下逐渐减弱的印迹。鞋底、滚动道具和其他接触部位都绑定已有探头。场景作者可以把任何接触面设为来源、接收面或清洗面。环境配置中的 transfer 启用这一层。

```js
import {createSystem} from './index.mjs'
const stage=createSystem({
  probes:[{id:'sole',actor:'A',joint:'heel',toe:'toe',radius:.07,load:350}],
  surfaces:[
    {id:'pool',kind:'water',bounds:[-1,-1,0,1],y:.14,depth:.18},
    {id:'bed',kind:'soil',bounds:[0,-1,1,1],cell:.025}
  ],
  transfer:{
    receivers:[{id:'tile',y:0,bounds:[1,-1,3,1]}],
    media:[
      {id:'film',sources:['pool'],targets:['bed','tile'],halfLife:5},
      {id:'sediment',sources:['bed'],targets:['tile'],wash:['pool'],halfLife:14}
    ]
  }
})
const frame=(tick,x)=>({tick,dt:1/24,time:tick/24,bodies:[],events:[],
  actors:[{id:'A',joints:{heel:[x,.07,0],toe:[x+.14,.07,0]}}]})
for (const [tick,x] of [-.5,.4,1.4].entries())
  console.log(stage.step(frame(tick,x)).channels.environment.transfer.deposits)
```

独立接线用 `createTransfer({...config.transfer,probes:config.probes})`，再调用 `step(frame,{contacts,surfaces,events})`。events 可省略，省略后仅统计帧末接触。snapshot 和 restore 保存携带量、上次落点、残余印迹及配置签名。改变配置后从原始轨迹重算。

- 输出 carried 按探头及材料保存相对携带量。marks 是尚未消退的世界印迹。deposits 只列本帧新印迹。每一印迹带 id、tick、probe、medium、surface、position、end、radius、amount。position 至 end 是接收面上的胶囊轴，radius 为半径，单位 m。绘制时按 surface 裁去边缘越界的像素，再用 medium 选择材质，amount 作为相对覆盖度。旧印迹不跟随演员移动。
- receivers 增加静态水平矩形面，bounds 为 [xMin,zMin,xMax,zMax]，y 默认为 0 m。无需为硬地面另建土壤动力学。来源和目标引用已有地表或独立矩形面的 ID，两类面应使用不同 ID。既有地表优先使用接触强度或排水体积分数，独立面使用轴线接触。落印时轴线与地面高度误差容限 tolerance 默认 0.008 m，可部分裁掉抬起的鞋尖。地面接触取静态基准高度。
- media 中每种材料独立配置 sources、targets，另可指定 wash、probes。清洗优先于采集。重叠目标按照 targets 顺序只选第一块。每帧按接触强度解析更新一阶吸附与损失，pickupRate 默认 12 s⁻¹，washRate 默认 18 s⁻¹。carryHalfLife 为携带量半衰期，默认 7 s。halfLife 为落印后半衰期，默认 12 s。
- 首次落地或沿面移动超过 spacing（默认 1.5 倍探头半径）时，转移剩余量的 deposit 比例，默认 0.45。保持接触无需重复盖印。离开后再次接触同一点可再次转移。丢失探头追踪时清除携带量与落点记忆，地面的已有印迹继续衰减。maxMarks 默认 256 条，超限先淘汰旧印迹。低于 0.00001 的覆盖度不予显示。
- 这一层是表现近似。携带量和印迹用归一化标量表示，没有物质质量、毛细作用或逐像素鞋纹。对同一帧内完全穿过的已有接触面，使用 enter/exit 的 alpha 区间乘以 0.5 估计平均暴露量。额外矩形面仅看帧末，滑移每个目标每帧最多一次落印。快速滚动时提高采样率有助于缩短轨迹间隙。未实现物体之间的二次沾染、对既有印迹的冲洗或坡面映射。

## 复现

```powershell
$env:TRANSFER_TAKES='C:/Users/26349/Documents/ZaojingReview/CinePhysics-1213/environment'
$env:MAP_DIST=Join-Path $env:TRANSFER_TAKES 'transfer'
New-Item -ItemType Directory -Force -Path $env:MAP_DIST | Out-Null
$env:TEMP=$env:MAP_DIST
$env:TMP=$env:MAP_DIST
$env:PYTHONDONTWRITEBYTECODE='1'
$env:NODE_DISABLE_COMPILE_CACHE='1'
node --test --test-concurrency=1 MapStudio/physics/environment/transfer.test.mjs
```

不设置 TRANSFER_TAKES 时只跑 7 个独立测试，包括同帧穿越、停留、退出再落脚、清洗、失去追踪、改变位置和尺度、旋转道具、24 与 60 Hz 一致性、快照撤销。第 8 个测试读取 [主样片](./README.md) 的 original、bypass、undo 三份 JSON 和 NDJSON，独立重放 24 fps 接触数据。输出目录留有 tests.log 和 takes.json。

| 测试片 | 作品帧 | 湿印次数 | 泥印次数 |
| --- | ---: | ---: | ---: |
| 原走位 | 288 | 10 | 4 |
| 横向改动 0.98 m | 288 | 0 | 4 |
| 撤销 | 288 | 10 | 4 |

测试中另加一块 x 从 2.44 m 到 4 m 的接收面。原走位 F108 右脚首次湿印的覆盖度为 0.4370，F126 同脚约 0.2232。四次泥印落在 F135、F144、F157、F166。原走位与撤销的逐帧材料输出 SHA-256 都是 `67f30f576dd621bc181d3d5fc3bfd0cec6e825fa92a0ee24d985c56224bfecaf`。这是对逐帧数据的验证，未把原样片视频当作新增印迹的画面证据。

## 依据与许可

- [Sucker Punch 在 PlayStation.Blog 公开的环境特效说明](https://blog.playstation.com/2021/01/12/how-stunning-visual-effects-bring-ghost-of-tsushima-to-life/)介绍了在不同身体部位累积泥迹的创作方式。此处采用显式探头和逐帧接触强度。
- [Naughty Dog 的 Artem Kovalovs 在 GDC 2021 的公开摘要](https://gdcvault.com/play/1027356/Enhancement-of-Particle-Simulation-Using)讨论静态和运动表面的附着及材料差异。本实现以世界坐标保存落印结果，独立于相机与渲染器。
- [Hunt、Johnson 与 Griffith，2006](https://pubmed.ncbi.nlm.nih.gov/16962161/) 的鞋底携土转移实验区分单次和重复进入。这里以此设计验证情形，衰减参数由作者调节，没有从实验拟合数值。

上述出版物和演讲版权归各自权利人，仅作参考和链接。代码独立编写，无游戏代码、素材、人物模型或外部依赖。
