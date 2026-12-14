# 贴坡走位试算

适用于已绑定脚掌、小腿和独立箱体的单人连续步行镜头。小腿目标进入箱体超过 10 毫米时，保留原作，并沿指定水平轴从近到远试走两侧。每次从同一份未贴坡动作重算，使用原场景的地形、道具、碰撞形状和物理参数。首个同时通过地面、障碍和接触检查的距离才会给出预览。同一距离的两侧都通过时选小腿穿入较浅的一侧。

## 接口

从 `MapStudio/physics` 调用。使用支持 Web Crypto 的 Node 或安全上下文中的浏览器。下例的 `source` 是已读取的 `cine/take@1`，`open` 可替换为工作台的求解器工厂。

```js
import {createTake} from './index.mjs'
import {optionsFor,signature,tryGuard} from './core/grade/portguard/index.mjs'

const choice = optionsFor(source)[0]
if (choice) {
  const expected = await signature(source)
  const request = {...choice, signature:expected, axis:[1,0,0]}
  const preview = await tryGuard(source, request, createTake, (deltaMM, tick) => {
    console.log(deltaMM, tick)
  })
  if (preview.project) {
    // 并排展示 source 和 preview.project，等待导演确认
    // const copy = await preview.approve(currentProject)
    // const original = await preview.undo(copy)
  }
}
```

- 传入 `id`、`boxId` 和原工程 `signature`。签名按 `JSON.stringify` 的 UTF-8 字节计算 SHA-256，用于核对版本。字段顺序变化也会引起失配。计算前校验，确认时再核对当前工程和预览版本，撤销时核对已确认副本。原对象始终不写入。
- `axis` 是世界 X、Y、Z 顺序的水平向量，自动归一化。省略时仅按当前骨盆首末水平路径取垂线。原地走动必须指定轴。`stepMM` 默认为 10，`maxMM` 默认为 80。只求有限离散网格内的最近解。距离和接触深度可能不单调，无连续最优保证。进度按 `progress(deltaMM,tick)` 返回，0 是原版，后续为正负横移毫米数。每次完整求解一条路线，建议在工作线程运行。
- 成功时 `project` 是供对照的可编辑副本，`offset` 是世界米制位移，`before`、`after`、`attempts` 记录指标与拒收理由。只在用户确认后调用 `approve`，将返回值保存到新文件。未经确认、无触发或所有尝试失败时不另存。无可行解会返回 `note`，没有 `project` 和确认方法。签名不符、地面来源异常等输入错误会抛出异常。
- 本地确认、撤销句柄为不可枚举属性。跨工作线程可直接克隆报告，宿主确认前需核对 `await signature(currentProject) === preview.signature` 和 `await signature(preview.project) === preview.candidate`，然后通过自己的确认与撤销会话另存。读取源文件不等于确认。复用旧预览前请核对初始版本。

## 运行与验证

先按 [另一份造境工程的试拍说明](../port/README.md) 生成三路输入，将 `PORT_RUN` 指向该次输出目录。`GUARD_OUTPUT` 是独立的运行输出位置。后两条完整双向试算各需原版加 16 个候选，串行执行。

```powershell
node --test --test-concurrency=1 core/grade/portguard/guard.test.mjs
node core/grade/portguard/run.mjs "$env:PORT_RUN" "$env:GUARD_OUTPUT" --test-confirm x
node core/grade/portguard/run.mjs "$env:PORT_RUN" "$env:GUARD_OUTPUT" --preview auto
```

`run.mjs` 每次创建新的 `run-*` 目录。只有测试选项 `--test-confirm` 模拟确认。末参数可选 `x`、`z`、`auto`。将 `GUARD_RUN` 指向 X 轴成功那次的目录，执行下列独立复测。

```powershell
node core/grade/portguard/verify.mjs "$env:PORT_RUN" "$env:GUARD_RUN"
```

`original.take.json` 是从上轮保留的失败参数重建的原作，逐帧求解摘要与原失败记录相同。`report.json` 记录各次试算。测试确认成功后才有 `confirmed.take.json`、`confirmed.trace.json` 和 `check.json`。重开后测回拖第 123、72、69、42、0 帧。独立复测核查工作线程克隆、过期工程、改动预览、撤销、双侧末档复算和三种不出预览的情况。

## 实测与取舍

山道试拍，124 帧、每秒 24 帧。原失败走位沿世界 X 移动 −750 毫米。表中距离单位为毫米，帧号从 0 开始。

| 项目 | 原始失败走位 | 沿 X 再移 +80 | 自动轴再移 +80 |
| --- | ---: | ---: | ---: |
| 小腿目标最大入箱 | 141.832，帧 78 | 0.890，帧 69 | 0.830，帧 69 |
| 脚掌目标最大入箱 | 0 | 0 | 0 |
| 受力后小腿最大入箱 | 0.345 | 0 | 0 |
| 刚体脚掌最深低于地面 | 0.502 | 0.564 | 0.581 |
| 支撑期脚跟、脚尖漂移 | 0.931、0.946 | 0.917、0.596 | 0.942、0.586 |
| 支撑期脚跟跟随偏差 | 1.875 | 2.021 | 2.076 |
| 全段脚跟跟随偏差 | 3.012 | 4.359 | 3.630 |
| 推箱帧、箱子水平净位移 | 17、607.39 | 2、35.83 | 2、35.86 |
| 演员、箱子触水帧数 | 65、108 | 66、123 | 66、123 |
| 结果 | 保留原作 | 供确认 | 拒收 |

- 两个方向逐档重算。X 轴 +60、+70 毫米仍穿入 21.29、7.65 毫米，−80 毫米仍穿入 153.72 毫米。X 轴 +80 毫米减少穿插，也大幅改变箱子去向。需要保留大幅推箱表演时应取消。三组均未碰门布，无新增受检障碍。
- 自动轴 +80 毫米产生约 +79.992 毫米 X、+1.130 毫米 Z 位移，承重跟随偏差超过本次上限 2.025 毫米，故拒收。将范围收窄至 10 毫米也无解。另一走位穿过门帘时小腿入箱为零，挪箱至干地的对照为 3.97 毫米，均不启动改动。
- 预览预算为目标腿脚入箱不超过 1 毫米，受力代理不超过 0.2 毫米。支撑目标高度误差不超过 0.01 毫米。实际脚掌穿地和支撑漂移各允许增加 0.1 毫米，上限分别为 2 和 1.5 毫米。承重跟随允许增加 0.15 毫米，上限 2.5 毫米。全段跟随限 5 毫米。这些是试拍选择，保留了实测残差。
- 统计每个作品帧的目标骨段和受力后碰撞代理。原三角面与刚体近似地面存在差异。检查非地面碰撞对、门布接触帧数、推箱和涉水是否仍发生，并用已有可见代理的包围盒保守筛查障碍。缺少代理的原始网格、两帧之间的扫掠和最终服装皮肤仍需另查。接触时刻、箱子轨迹与波纹可改变，脚步位置改动后需重新审片。
