# 贴坡场景的脚步预览

从 `~/Documents/ZaojingReview/CinePhysics-1213/core/project/kit-NOT1T4/review/index.html` 打开第 7、8 组原速片段。在页尾下载“调整膝盖后”的任一版本，在同页工作台选“打开作品或镜头”。选择“贴坡 · 调整脚步”，点“计算预览”。左侧保留已确认的走位，右侧试算摆动脚并重新计算箱子、门、布和水。可以在计算中取消，也可以看完再放弃。确认后可另存试拍记录、重开继续编辑，撤销和重做都先预览再确认。

点“脚掌近景”会跳到右侧脚掌进入箱体最深的帧。建议切到反面，侧面可能被另一条腿挡住。腿和脚同时进入箱子时，画面下方分别给出最深的小腿和脚掌。测量基于动作骨点和动态箱体，单位为毫米。[脚步求解和适用范围](../step/README.md)

| 三条路线 | 脚掌最深 | 小腿最深 | 单脚超过 1 毫米的帧数 | 箱心同帧最大偏移 |
| --- | --- | --- | --- | --- |
| X 加 8、Z 加 69 厘米 | 2.74 → 2.11 | 4.47 → 4.32 | 2 → 2 | 22.40 |
| Z 加 75 厘米 | 11.01 → 6.19 | 16.05 → 14.44 | 4 → 7 | 46.56 |
| 门和挂布 | 无需调整 | 保留原动作 | 不变 | 0 |

第二条路线第 8 帧右脚穿入改善，第 25 帧左脚从 6.10 增至 6.19 毫米。超过 5 毫米的单脚帧数从 4 减为 3。整段的腿脚进入箱体帧数从 15 增至 21。动作改变了箱子去向，不能只看最高值决定采用。各条路线中演员都在水里 124 帧，门帘路线碰布 21 帧。脚步有变化的两个镜头在承重区间逐帧核对骨点和旋转，均与上版一致。

## 复核

实测根目录为 `~/Documents/ZaojingReview/CinePhysics-1213/core`。脚步试拍基于此前贴坡的驱动和小腿计算，两个输入还经过膝盖调整。改变走位会按新位置重新贴坡并清除上一次的脚步、膝盖指标。只移动箱子会保留已确认的表演，先前接触统计随即失效。

- `grade/step/check-22/result.json` 保留工作台操作结果，同目录有两组正反面影片、近景和已保存的工程。两次试算耗时分别为 5.37 和 5.28 秒，影片为缓存后按作品帧率回放。
- `grade/step/run-2UOr9T/report.json` 是独立 SDK 复算，含每条路线的承重、脚步改动、布、水、箱子和位置误差。`movie-Hgdvr0/view.mp4` 三条路线均保留原速。
- `project/kit-NOT1T4/review.zip` 是本地交付包。试拍记录可在工作台打开，坡地试拍尚未写成导演片场原生的角色骨骼轨道。画面使用简化的腿脚和碰撞体。场景有一个没有可绘制碰撞形状的节点，工作台会提示跳过。

在 `MapStudio/physics` 下运行，最后的输出位置使用新目录。

```powershell
$c="$HOME/Documents/ZaojingReview/CinePhysics-1213/core"
node --test core/grade/step/step.test.mjs
node core/studio/check-ensemble.mjs "$c/studio/director22.html" "$c/grade/step/run-2UOr9T" "$c/grade/step/test-next" --step "--from=$c/grade/placement/check-18" --video
node core/project/kit/build.mjs "$c" --steps
node core/project/kit/check.mjs "$c/project/kit-NOT1T4" --steps
```
