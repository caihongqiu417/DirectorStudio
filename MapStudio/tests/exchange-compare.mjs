/** Join three independent native surface measurements in SDK coordinates. */
import {readFile,writeFile} from 'node:fs/promises'
import assert from 'node:assert/strict'
const [source,director,report]=process.argv.slice(2)
if(!source||!director||!report)throw Error('Expected profile.json, resaved.walk.csv, new report.json')
const profile=JSON.parse(await readFile(source,'utf8'))
const lines=async path=>(await readFile(path,'utf8')).trim().split(/\r?\n/)
async function host(path,sign){
  const [header,...data]=await lines(path)
  const names=header.split(',')
  const result=[]
  assert.equal(data.length,profile.points.length,path)
  for(let i=0;i<data.length;i++){
    const row=data[i].split(',')
    const value=key=>Number(row[names.indexOf(key)])
    const p=profile.points[i]
    assert.equal(value('sample'),i,path)
    for(const [key,expected] of Object.entries({x_m:sign*p.x,z_m:p.z,design_y_m:p.y})){
      const tolerance=Math.max(1,Math.abs(expected))*2e-7 // 32-bit transform
      assert(Math.abs(value(key)-expected)<tolerance,path+' '+key+' sample '+i)
    }
    const height=value('result_y_m')
    assert(Number.isFinite(height),path+' height sample '+i)
    if(names.includes('blocked'))assert.equal(value('blocked'),0,path+' physical obstruction '+i)
    if(names.includes('mesh_y_m')){
      assert.equal(height,value('mesh_y_m'),path+' procedural override '+i)
      assert(value('module_normal_y')>0,path+' normal '+i)
    }
    result.push(height)
  }
  return result
}
const unity=await host(source.replace(/\.json$/,'.unity.csv'),-1)
const unreal=await host(source.replace(/\.json$/,'.ue.csv'),1)
const film=await host(director,-1)
const rows=profile.points.map(({x,y,z},i)=>{
  const values=[unity[i],unreal[i],film[i]]
  return {i,x,y,z,unity:unity[i],unreal:unreal[i],director:film[i],
    spread:Math.max(...values)-Math.min(...values),delta:Math.max(...values.map(v=>Math.abs(v-y)))}
})
function maximum(key){
  const r=rows.reduce((a,b)=>a[key]>=b[key]?a:b)
  return {index:r.i,metres:r[key]}
}
const stats={worldId:profile.worldId,samples:rows.length,maxAcrossHosts:maximum('spread'),maxToDesign:maximum('delta')}
await writeFile(report,JSON.stringify({stats,rows},null,2),{flag:'wx'})
console.log('ZAOJING_COMPARE',stats)
assert(stats.maxToDesign.metres<=profile.step)
