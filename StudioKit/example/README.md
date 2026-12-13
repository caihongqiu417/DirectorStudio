# 驿站前的结绳排练

这个无界面示例从空地图搭起驿站和石路。阿南向前走 0.60 米，秋水随后退一步，绳子随两人间距变化而下垂。两人的动作由 NPC 沙盒编排，绳子由场景物理 SDK 逐帧解算。无需模型、浏览器、语音服务或引擎。

## 运行和复测

要求 Node.js 22.16 或以上版本。保留 `MapStudio`、`NpcSandbox`、`StudioKit` 三个同级目录。第一次在 MapStudio 运行 `npm ci` 安装 TypeScript 加载器和地图依赖。本例用到的 NPC 与物理模块没有额外运行依赖。

在 MapStudio 目录运行以下命令。输出目录必须尚未存在，已有项目只读。

```powershell
node --import tsx --test ../StudioKit/example/index.test.mts
node --import tsx ../StudioKit/example/index.mts ../take-one
node --import tsx ../StudioKit/example/index.mts ../take-two ../take-one
```

第一次输出后，可把 `take-one/script.json` 第二拍的 `approach` 改为 `listen`，再执行第三条命令。重开的演员会留在原处，绳索轨迹和总帧数会改变。也可在 `navigation.json` 移动两人的起点。程序先检查路线，若放入挡路物件或换成不可通行的位置，会在写文件前终止。

## 可编辑数据

| 文件 | 用法 |
| --- | --- |
| world.json | 用地图工作台打开。包含道路、建筑与地形，原点在场地中心。 |
| navigation.json | 通行标记按演员 ID 绑定。两位演员之间需要一条平坦的直连路，间距 1.4 至 5 米。二维坐标为 XZ。 |
| script.json | 编辑演员表和镜头顺序。示例支持无声的 listen、react、approach 和 retreat。 |
| rope.json | height 是握点距地高度，sag 是初始绳中点下垂量，单位为米。segments 是 4 至 64 的整数。 |
| npc.take.json | 用 NPC 沙盒打开，保留演员和六拍时间轴。沙盒单独打开时采用其自身舞台，地图和绳索通过联合示例接入。 |
| physics.take.json | 场景物理的 cine/take@1 源文件。传给本例的 replay 函数可以从初始绳形和逐帧锚点独立重放。 |
| samples.json | 每帧的 tick、演员 Root 与 Grip 世界坐标、绳索顶点 vertices 和锚点误差 pinError。 |
| report.json | 记录帧率、总帧数、检查的回拖帧、步行与锚点误差、站位和全帧 SHA-256。 |

重新生成时读取前四个文件。后四个文件是导出结果，修改它们不会覆盖联合示例的输入。所有三维坐标为右手系、Y 向上、单位米。第 0 帧为起点，时刻为 tick / fps 秒。

## 调用顺序及边界

1. 在内存中用地图 SDK 的 Session 预览并确认新样例，调用 compile、buildNavigation、route 与 replayWalk。载入旧项目时只读地图。每帧把 NPC 的落点交给 walk 再次检查。
2. 沙盒 compile 读取预先写好的无声分镜，Stage 按作品时钟前进，blockingAt 给出两人的相对走位。宿主把局部横向转换到地图的两站位连线，保留米制步幅。
3. 以两位演员根节点上方的固定偏移作握点代理，传给绳索求解器。通过 createTake 遍历全片，再从检查点跳到中段、片头、片末，分别比较全帧数据。默认样例为 30 fps、176 帧，复查帧为 88、0、175。

本例验证站位、走位与单向绳索响应。握点是宿主提供的代理，不含手指蒙皮、人体反向受力或斜坡地面碰撞。自动化测试另查旋转换位、取消走位、预览阻塞、错误绑定和重新打开。
