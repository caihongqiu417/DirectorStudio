import assert from 'node:assert/strict'
import {signature} from '../portguard/index.mjs'

// Compare the authored scene and every motion channel exactly. Only the
// derived scalar diagnostics tolerate tiny cross-runtime rounding differences.
export function compare(saved,sdk){
  assert.deepEqual(Object.keys(saved.metadata.portGuard),Object.keys(sdk.metadata.portGuard))
  const target=structuredClone(sdk)
  for(const row of ['before','after']){
    const a=saved.metadata.portGuard[row],b=target.metadata.portGuard[row]
    for(const [k,v] of Object.entries(b)){
      if(typeof v!=='number')continue
      assert(Number.isFinite(a[k])&&Math.abs(a[k]-v)<1e-9,row+'.'+k)
      b[k]=a[k]
    }
  }
  assert.deepEqual(saved,target)
}

export async function comparison({record,include,groups}){
  const ui='grade/guard-ui28',ref='grade/portguard/run-89PjCr'
  const work=await record(ui+'/result.json')
  const test=work.clips[0]
  assert.deepEqual(work.errors,[])
  assert(test.auto&&test.interrupted&&test.undo&&test.redo&&test.reopen&&test.repeat)
  const report=await record(ref+'/report.json')
  assert.equal(test.before,report.signature)
  assert.equal(test.sdk,report.candidate)
  const original=await record(ref+'/confirmed.take.json')
  assert.equal(await signature(original),test.sdk)
  const saved=await record(ui+'/approved.take.json')
  assert.equal(await signature(saved),test.after)
  compare(saved,original)
  const {before,after}=saved.metadata.portGuard
  await include('guard/initial.take.json',ui+'/unchanged.take.json',test.before)
  await include('guard/approved.take.json',ui+'/approved.take.json',test.after)
  groups.push(['山路试走两侧','横移 80 毫米。小腿目标穿箱 '+before.shin.toFixed(2)+' → '+after.shin.toFixed(2)+
    ' 毫米。箱子水平净位移 '+before.travel.toFixed(1)+' → '+after.travel.toFixed(1)+' 毫米。',
    '左侧是失败原稿。右侧仍推箱，但接触从 '+before.hits+' 减到 '+after.hits+' 帧。骨段估算，未检查服装蒙皮。',
    [[after.tick,'调整后最近'],[before.tick,'原稿穿入最深']],ui,['front','reverse']])
  return '<div class="row"><strong>山路试走两侧</strong><a href="guard/initial.take.json" download>穿箱原稿</a><a href="guard/approved.take.json" download>横移后</a></div>'+
    '<p>打开穿箱原稿，选“贴坡 · 试走两侧”，沿世界 X 轴试算。自动方向会因支撑脚跟偏差过大而保留原稿。看完两版箱子走向再确认。审片列表末尾有正反面录像。</p>'
}
