# 两人递物的独立复核

两件作品都在 F24 从递出者右手切换给接收者左手，接收者持有到 F51。两件的手和道具都在移动。没有观察到提前切换、接手时道具跳走或持有人回跳。第二版消除了这两段实测中的三角面相交，F24 原有的较大折腕仍在。手套靠近道具也不能证明手指夹紧、摩擦足够或实际承重。

## 重跑

从 MapStudio/physics 运行。$core 指向本机审片资料的 core 目录。需现有 Python 3.14、NumPy、SciPy、Pillow、.NET 10、FFmpeg、Node、Playwright Core、本机浏览器和微软雅黑。脚本只读已采集的工程、轨迹与网格。几何使用 CPU，播放使用禁网、禁 GPU 的独立浏览器，无需启动 Unity 或服务。

~~~powershell
$p = "$core/project"
$out = "$p/exchangecheck"
$tool = 'core/project/exchangecheck'
$base = "$p/exchangehost/host-i402lsz1"
$first = "$p/exchange/host-f0xlalo6"
$second = "$p/exchange/host-ul1osfbh"
New-Item -ItemType Directory -Force "$out/tmp" | Out-Null
$env:TEMP = $env:TMP = "$out/tmp"
$env:MAP_DIST = "$out/dist"
$env:UV_THREADPOOL_SIZE = '1'
$env:OPENBLAS_NUM_THREADS = $env:OMP_NUM_THREADS = '1'
python -B "$tool/test_exchange.py" -v
python -B "$tool/run.py" "$second" "$out" --before "$base" "$out/report-ysqnhh_f" --film
~~~

将 $second 换成待验的实采目录即可复用。去掉 --film 只做数值复核。每次输出新建的 series-* 路径。读取 series.json 的 report、pairs、film 字段获取相对目录。只验一件可追加 --keys 0。五个单测涵盖左右换位、故意落空、错误工程与摘要、越界编辑、四元数反号、整帧与帧间归属、严格交点与共面接触的区别。

没有原版报告时先重算一次。将上面 --before 后的第二个目录换成新建 series-* 下的 report-*。以下两条命令分别重算原版和复播现有四片。

~~~powershell
python -B "$tool/run.py" "$base" "$out" --plain "$p/holdtrack/host-4c36_65q" --archive "$p/player/surface-926t7nsc"
node --v8-pool-size=1 "$tool/check.mjs" "$out/series-1v8bexp_/film-thpdtl0n"
~~~

只查现有回采里的未编辑顶点漂移可运行下列命令。

~~~powershell
python -B "$tool/delta.py" "$base" "$second" "$out"
~~~

## 输入和边界

- 一次只接收一条正常的两人交接，要求原生包、每帧状态、四手指骨分类、正反向骨架、四手及道具的最终三角面均有匹配摘要。具体字段见 [采集器](../exchangehost/capture.py)。按作品本身的交接人、手别与帧号找角色。原片分别与 holdtrack 的 plain-0、plain-1 及早期 0-author、1-author 对照，包、正反向读数和 104 帧网格字节一致。该 holdtrack 目录中不带 plain 前缀的两件要求故意落空，均实测拒绝。它们的 F36 放手与此处 F24 转交无关。
- 后续修改须为 EX1 双臂编辑。比较器检查原包摘要、世界骨架和状态绑定，剥离 holdTrack 后的项目内容必须与原版一致。按帧比对道具位置、旋转、尺度和持有人，再量实际手腕和手肘与轨道目标的误差。候选与原版的演员世界姿态用 Unity 原生坐标，EX1 世界坐标转换时镜像 X。位置差以毫米、转角以度计。
- 逐帧读取播放器的四手和实物三角面，材质与三角序号保留。四组手对物、六组异手之间都求最近距离。掌垫分别量到实物表面和指定握点。手部网格限于采集器选取的腕骨子树，身体、袖子和场景不在这十组内。复用了 [距离](../gripcheck/Distance.cs)、[十组搜索](../holdmeasure/AllPairs.cs) 和 [线性扫掠](../sweep/Linear.cs)。每一帧和区间按材料组合独立抽一处严格相交，用 Python 开线段与三角形求交，原片共重现 95 处。帧间按对应顶点直线插值，实际引擎小数帧和受力没有测量。相交对数不表示穿透深度。
- 复算肘到腕与腕到中指根方向夹角、腕世界转角、腕相对前臂转角。物件随手稳定性按 F24 为起点，换算到接收者腕骨局部后量最大位移和转角。1.5 毫米沿用原有持有检查的观察范围，所有正间隙仍按实际数值保留。原片 F10–13 两只交接手都在该范围外，第二版每帧当前持有手都在范围内。

## 实测

每件 52 帧，24 帧每秒。编号 0 为罗盘，1 为青釉杯。下表前五行是第二版测量，其中交接帧及道具全段世界姿态均与原版一致。

| 项目 | 罗盘 | 青釉杯 |
| --- | ---: | ---: |
| F23 至 F24 道具位移、转角 | 0.049 mm、0.832° | 0.560 mm、0.642° |
| F24 递出、接收手面至物 | 0.497、0.444 mm | 0.491、0.480 mm |
| F24 递出、接收掌垫至物面 | 1.530、4.326 mm | 1.332、6.850 mm |
| F24 至 F51 接方掌心、道具净位移 | 502.74、617.92 mm | 495.67、539.83 mm |
| 接收腕局部道具最大位移、朝向差 | 0.225 mm、0.000056° | 0.913 mm、0.000061° |
| 原版递出手与实物相交 | F3–8、28、30 | F6–7、30 |
| 原版接收手与实物相交 | F19、20 | F20、21 |
| 原版两只交接手相交 | F19–21、31 | F20–23、30 |
| 给方 F30 腕相对前臂单步转角，原版 → 首版 → 第二版 | 42.06° → 53.39° → 44.01° | 33.09° → 40.78° → 34.66° |
| 给方 F24 肘腕折角，三版相同 | 97.71° | 79.14° |
| 第二版所有十组最近间隙 | F39，0.2212 mm | F8，0.2283 mm |
| 第二版两只交接手最近间隙 | F19，0.9961 mm | F24，1.8201 mm |
| 第二版目标肘腕位置最大误差 | 0.000238 mm | 0.000292 mm |

首版和第二版分别在 104 帧、102 个相邻区间里均未检出相交或未决。原片罗盘 F17→18、杯 F16→19 的接收手与道具存在仅在帧间出现的穿越。第二版接手后，递出手在罗盘 F28、杯 F29–30 仍短暂接近道具，最近面相距约 0.820、0.409 毫米。此时掌垫已分别退至约 21、19 毫米。给方退手仍有残留腕转。道具最大单帧位移在 F33，分别 125.90 和 109.11 毫米，最大单帧旋转在 F32，均约 26.8°，接收手随同运动。

两版原生道具顶点和未改帧的世界骨架均保持。罗盘未编辑的手部顶点存在最大 0.00095554 毫米的数值差，杯为 0。不能把罗盘的未改网格称作逐字节不变。*.delta.json 按三角序和材料核对全部顶点，maxInactiveMm 取每帧所有未修改手及道具的最大位移，maxQuietMm 仅统计没有编辑的帧，maxPropMm 是全段道具峰值，maxHandsMm 为四只手各自未改时的峰值。rows[].inactiveMm 最后一列是道具，正在调整的手记 null。

## 证据索引

所有路径相对 $out。

| 用途 | 本机目录或文件 |
| --- | --- |
| 原版几何、汇总、独立交点 | audit-_t2pxx1l、report-ysqnhh_f、cross-jm37z647 |
| 同一作品旧采与复采的构图预检 | film-f_jpjy44，未用于评价改进 |
| 首版几何与姿态、顶点漂移 | series-wehq__6s、delta-7e2o2zki |
| 第二版总索引 | series-1v8bexp_/series.json |
| 第二版十组几何、逐帧汇总 | series-1v8bexp_/audit-z_9ua299、series-1v8bexp_/report-c8kgtrse |
| 第二版原速片及哈希 | series-1v8bexp_/film-thpdtl0n/film.json |
| 第二版整段实播 | series-1v8bexp_/film-thpdtl0n/watch-ZzIPkj/report.json |

四段 MP4 为 0-front、0-reverse、1-front、1-reverse。每段 1408 × 908，左列原轨，右列调整后。上排固定双人世界骨架，关节间用胶囊表示，四手和道具使用实采三角面。下排近景共用原道具的跟随路径。色彩用于分人，非最终灯光材质。复看时罗盘反面 F31 可看到交叠的手指分开，原动作 997 对面相交降至零。杯正面 F20 由 636 对降至零。四片在同一个断网软件浏览器依次以 1 倍速播至结束，共收到 208 帧回调，无浏览器丢帧或超过一帧的迟帧。实际观测仅适用于本次播放环境。
