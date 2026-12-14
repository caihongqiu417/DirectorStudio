# 接手与退手审片页

在本机私有项目目录打开 pathdesk/editor-UXFxsv/index.html。两栏为同一机位和同一时间。左边是已经补了握面方向的试排，右边是 [提前绕行并稳定肘向](../castpath/README.md) 的新版。若想追溯最初的三份原作，请看 [原作与握面试排](../castdesk/README.md)。两页都使用同一套离线播放和可撤销的确认逻辑。

先播放整段，再点“看原突变”或“看退手”，用上一帧回到第 34 帧，和第 35 帧来回对照。第 35 帧是两个版本回到共同姿势的时刻。切换反面，检查手靠近和分开时有没有穿过物体。右栏减少了空手跳动，持物手、穿戴和腕弯仍未解决。表中的退手肘部最大步长只统计交接帧后到结束持有前的递出方。腕部两项统计整段双手。

点击“选择这次试排”后可取消。“确认并另存试排”下载可编辑的独立副本。撤销恢复本页的握面版，不会删除已下载的文件。重做还原本页的绕行版。工程重放需带 EX1 读取器的播放器。页面仅适合本机授权的测试资料，不要上传页面或生成物。

在 MapStudio/physics 下运行，$p 指向私有 CinePhysics-1213/core/project。构建前核对实采、两轮重开、影片和媒体摘要，复用 [原审片页](../castdesk/) 的控件与会话，构建时检查标题、表格和新增书签的插入位置。需已有 esbuild 和 playwright-core。第一行命令可以单独核对既有结果。

```powershell
node core/project/pathdesk/verify.mjs $p
node core/project/pathdesk/build.mjs $p
node core/project/pathdesk/play.mjs $p editor-UXFxsv
```

复验记录在 editor-UXFxsv/check-K2CJ7k。浏览器断网，两件正反原速播放到结尾，书签、逐帧、机位切换、半速、循环、取消和确认均已实际操作。六份下载逐字节匹配确认、撤销和重做时的工程。第一页正面片从跳转后开始计数时少收到一次回调，独立从头播放的四条记录共 306 帧均已收到，见 castpath/series-rj3pm8i8/film-9e0wvlno/watch-HRsDt0/report.json。重新生成应替换页面、检查目录与两个摘要。
