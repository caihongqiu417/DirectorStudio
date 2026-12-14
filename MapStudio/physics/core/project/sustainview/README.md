# 山道推箱 · 上身受阻前倾原速复看

固定全身看得清箱子何时倾斜、演员何时迈过箱子。前倾变化较小，建议再看下方肩部并排。鞋边跟拍可以定位明显贯穿，毫米级间隙仍需结合实测表面判断。

## 从哪一段看起

以下影片都在取证根目录 core/project/sustainview 下。每支 1640 × 988，按真实工程时基 24 帧每秒逐帧编码。画面左上为同一走位关闭前倾，右上为开启前倾。下方肩部用同一尺度跟随骨盆，虚线取关闭前倾时的头部骨点。下方鞋边跟随右脚，显示开启前倾的版本。只有两版骨盆和腿部骨点、箱体与接触逐帧一致时才允许共用鞋边画面。

| 工程与走位 | 固定侧面 | 对侧和鞋边 | 播放长度 |
| --- | --- | --- | ---: |
| 143 帧正向 | film-9w19azjk/0-side.mp4 | film-9w19azjk/0-other.mp4 | 5.958 秒 |
| 143 帧反向换位 | film-9w19azjk/1-side.mp4 | film-9w19azjk/1-other.mp4 | 5.958 秒 |
| 147 帧正向延长推箱 | film-9jh4sc0f/0-side.mp4 | film-9jh4sc0f/0-other.mp4 | 6.125 秒 |

- **143 帧正向**在 F71 开始前倾，F85 上身角度差 3.535°，头部位移 30.684 毫米。侧面全身的头部横移 5.39 像素，肩部放大 8.35 像素。F94 附近离箱后上身仍有余势，到 F110 后差值小于 0.001°。F82 标出的 4.92 毫米穿入峰值发生在 F81.5。只看 F82 的鞋边无法判明这个子步的深度。
- **143 帧反向换位**在 F68 开始变化。F85 上身角度差 3.743°，头部位移 32.493 毫米。F82 至 F89 侧面跟拍中右小腿中段被箱体切断，对侧机位容易被箱面遮住。F88.875 网格进入箱内 126.102 毫米。虽然上身有明显反应，箱体接触仍失败。
- **147 帧正向**峰值在 F84，角度差 3.563°，头部位移 30.930 毫米。F97 仍有冲量，F114 后前倾回到 0.001° 内。这版延长了推箱时段，F81.5 的右鞋穿入和右小腿受力时离箱仍然存在。严格复核见 audit-1t268dcw/strict.json，允许全身穿入 5 毫米时联合条件连续满足 718.75 毫秒，收紧到 1 毫米后为零。另存的反向测量目录为 audit-lisnukv3，反向未制作 147 帧影片。

原速播放使用一个离线浏览器依次播放到 ended，禁用图形和硬件视频加速。143 帧四片在 film-9w19azjk/replay-bnXW3k/report.json 记录到 572/572 帧回调，147 帧两片在 film-9jh4sc0f/replay-tkzmeq/report.json 记录到 294/294 帧回调，两次均未记录浏览器丢帧或迟于首帧推算时间一个帧间隔以上的帧。各目录另有 seen-7glle8fe 和 seen-p4loli1y，保留解码后的起势、接触、前倾、分离和末帧缩图。observed.json 逐帧记录两栏最大通道差至少 30 的像素数。压缩噪声会造成微小差异，此数只辅助复看。

## 输入和检查

使用同级 sustaincheck 的工程与轨道摘要、逐子步测量以及独立碰撞对照。143 帧正向从 tail0 到 run-0gBjVw/forward，反向从 swap-wnd5RV/swap 到同轮 reverse。147 帧使用 run-5Ra6I6/forward 自己的时间曲线从原走位重新生成前倾前工程，留存在 swap-WEK808/swap.take.json，与其 metadata.sustain.body.reference 摘要相同。147 帧前倾前和开启版分别对应 audit-ibkpzx2e、audit-1t268dcw。

生成时按源文件 SHA-256 查找审核目录，核对蒙皮、表演、求解时基、接触日志及上身驱动摘要。重开 SDK 工程，逐帧应用 GLB 局部关节变换，用正交深度缓冲以双倍分辨率绘制，再缩小输出。每个 film.json 记录两版输入、代码与影片摘要、固定机位和投影差。摘要校验用于证明输入相互匹配。refused.json 记录三组真实作品两两错配，错用审核目录、冲量日志或前倾前工程共 18 次均拒绝。

只显示排练演员、箱体和原两块地面。使用区分部位的检查色和示意阴影，省略环境装饰。前倾关闭版已经包含步态减速，影片只核对上身跟随。原动作对照、全身表面、承重、双腿相交和持续受力口径见[独立复核说明](../sustaincheck/README.md)。画面中冲量和穿入按当前作品帧结束的八个子步合计和取峰值。首帧只显示 F0。原速测量反映已缓存影片的播放性能。未启动引擎或重新采集 Unity 成片。

## 复现

从 MapStudio/physics 运行。$core 指向取证根目录的 core，需已有 Node、Rapier 0.21.0、three、Python、NumPy、Pillow、微软雅黑、FFmpeg、ffprobe、Playwright 和本机 Chromium 浏览器。下例使用留存的审核数据。程序创建新目录，第二组前倾前工程如需重算，可先运行下方的替代命令。

~~~powershell
$tool = 'core/project/sustainview'
$check = 'core/project/sustaincheck'
$prior = "$core/project/sustaincheck"
$out = "$core/project/sustainview"
$src = "$core/grade/sustain"
$short = "$src/run-0gBjVw"
$long = "$src/run-5Ra6I6"
$before = "$out/swap-WEK808/swap.take.json"
New-Item -ItemType Directory -Force "$out/tmp" | Out-Null
$env:TEMP = $env:TMP = "$out/tmp"
$env:MAP_DIST = "$out/dist"
$env:UV_THREADPOOL_SIZE = '1'
python -B "$tool/movie.py" "$prior" "$out" --pair '正向走位' "$src/tail0.take.json" "$short/forward.take.json" --pair '反向换位' "$prior/swap-wnd5RV/swap.take.json" "$short/reverse.take.json"
python -B "$tool/movie.py" "$out" "$out" --pair '正向走位 · 延长推箱' "$before" "$long/forward.take.json"
python -B "$tool/guards.py" --pair "$prior" "$src/tail0.take.json" "$short/forward.take.json" --pair "$prior" "$prior/swap-wnd5RV/swap.take.json" "$short/reverse.take.json" --pair "$out" "$before" "$long/forward.take.json"
~~~

对两个新输出目录分别运行播放和解码检查，$film 指向本次打印的 film 目录。只调机位可给 movie.py 增加 --still 0 85 142。

~~~powershell
node --v8-pool-size=1 "$tool/check.mjs" "$film"
python -B "$tool/sheets.py" "$film"
~~~

以下命令可以独立重建 147 帧前倾前工程与双方的审核记录。重建时先在新输出目录完成审核，再传给 movie.py。

~~~powershell
$walk = "$core/grade/recouple/run-i7vPAD/forward.take.json"
$swap = node --v8-pool-size=1 "$check/swap.mjs" "$walk" "$long/forward.take.json" "$out"
$before = "$swap/swap.take.json"
python -B "$check/sample.py" "$before" "$out" --baseline "$walk"
python -B "$check/sample.py" "$long/forward.take.json" "$out" --baseline "$walk"
~~~
