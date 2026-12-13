/** The board contains screen captures from the two recorded runs, never drawings of the scene. */
import {chromium} from 'playwright-core'
import {readFileSync,writeFileSync} from 'node:fs'
import {dirname,join,resolve} from 'node:path'
import {strict as assert} from 'node:assert'
import {strFromU8,unzipSync} from 'fflate'
import {compile,readWorld,horizontal,rotate} from '../../sdk/index.js'

const dir=dirname(resolve(process.env.MAP_DIST!))
const run=process.argv[2]||'run2',extra=process.argv[3]||'exchange2'
const get=(p:string)=>readFileSync(join(dir,p))
function project(p:string){
  const data=unzipSync(get(p+'.zaojing'))
  return readWorld(JSON.parse(strFromU8(data['world.json'])))
}
const a=project(run+'/table'),b=project(run+'/two-copies'),c=project(run+'/hills')
const pair=compile(b),result=compile(c),source=compile(a)
const position=(j:number)=>pair.byId.get(b.nodes[j].id)!.position
const placements=[0,4].map(k=>{
  const yaw=b.nodes[k].rotation[1]
  const root=position(k)
  const base=source.byId.get(a.nodes[0].id)!.position
  const children=a.nodes.map((n,i)=>{
    const src=source.byId.get(n.id)!,dst=position(k+i)
    const local=rotate([src.position[0]-base[0],src.position[2]-base[2]],yaw)
    const diff=Math.hypot(dst[0]-root[0]-local[0],dst[1]-root[1]-(src.position[1]-base[1]),dst[2]-root[2]-local[1])
    assert.ok(diff<1e-7)
    const q=pair.byId.get(b.nodes[k+i].id)!
    if(n.rest)assert.equal(q.rest,b.nodes[k].id)
    return {name:n.name,position:dst,relativeErrorM:diff,
      support:q.rest??null,footGapM:q.rest?null:dst[1]-pair.ground.floor(horizontal(dst),dst[1],.002)}
  })
  return {yaw,children}
})
const moved=c.nodes.map((n,i)=>{
  const final=result.byId.get(n.id)!.position
  const delta=final.map((v,j)=>v-position(i)[j])
  assert.ok(Math.hypot(delta[0]-(i===1?.08:0),delta[1],delta[2])<1e-7)
  return {id:n.id,name:n.name,deltaM:delta}
})
assert.deepEqual(c.nodes.slice(4),b.nodes.slice(4))
const room=project(extra+'/inside')
assert.deepEqual(room,project(extra+'/inside-reopened'))
const recordings=[run,extra].map(r=>{
  const {duration,sourceHz,frames}=JSON.parse(get(r+'/work-time.json').toString())
  const {shots,errors,gpu}=JSON.parse(get(r+'/trace.json').toString())
  assert.deepEqual(errors,[])
  const start=frames[0].t
  return {r,gpu,duration,sourceHz,events:frames.length,
    shots:shots.map((s:{time:number,name:string})=>({atSec:Math.round(s.time/1000-start),name:s.name}))}
})
writeFileSync(join(dir,'checks.json'),JSON.stringify({placements,moved,recordings},null,2))
const entries=[
  [run,'00-empty','从空工程开始','选小物，点地面试放'],
  [run,'02-table','把壶和碗放上桌','支点跟随茶桌'],
  [run,'05-shelf','保存为自己的作品卡','保留桌、凳、壶、碗四个独立物件'],
  [run,'06-slope-check','换地形先检查落脚','坡度不合适，换一个位置'],
  [run,'10-pair','一张卡，两个方向','两组分别转 90° 和 −90°'],
  [run,'14-back','拆开一组，从背面复看','只把水壶向东挪 8 厘米'],
  [extra,'04-original','打开已有工程','原机位对照，旧物和附件留在原处'],
  [extra,'05-in-place','在室内放下同一套茶席','调整视线，看清壶、碗和桌脚'],
  [run,'20-exchange','换一组不同题材的物件','发电机与周转箱也能存卡、旋转和换景'],
]
const browser=await chromium.launch({headless:true,executablePath:process.env.ZAOJING_BROWSER||
  'C:/Program Files/Google/Chrome/Application/chrome.exe',args:['--disable-gpu','--disable-background-networking']})
try{
  const page=await browser.newPage({viewport:{width:1800,height:1200},deviceScaleFactor:1.5})
  await page.setContent(`<meta charset="utf-8"><style>
  *{box-sizing:border-box}body{margin:0;padding:45px 54px;background:#f0efe8;color:#153e35;font:20px 'Microsoft YaHei UI'}
  header{display:flex;align-items:center;justify-content:space-between;border-bottom:2px solid #21493e;padding-bottom:22px}
  h1{font-size:42px;margin:0;letter-spacing:2px}b{font-size:18px;font-weight:500}
  main{display:grid;grid-template-columns:repeat(3,1fr);gap:28px 20px;margin-top:30px}
  article{background:#fff;padding-bottom:18px;border-radius:10px;overflow:hidden}
  img{width:100%;display:block}h2{font-size:23px;margin:15px 18px 6px}span{color:#ad6e32;font-size:20px;margin-right:14px}
  p{font-size:17px;color:#557068;margin:0 18px}footer{margin-top:22px;font-size:16px;color:#49685d}
  </style><header><h1>小景工坊　从空地到作品卡</h1><b>造境　 /　真实操作记录　 /　软件渲染</b></header>
  <main>${entries.map(([r,img,title,note],i)=>`<article><img src="data:image/jpeg;base64,${get(r+'/'+img+'.jpg').toString('base64')}"><h2><span>0${i+1}</span>${title}</h2><p>${note}</p></article>`).join('')}</main>
  <footer>原始操作画面来自两次独立录制。第 7、8 格用首轮导出的茶席卡复拍，同一机位对照原工程和确认结果。</footer>`)
  await page.screenshot({path:join(dir,'process.jpg'),fullPage:true,quality:95})
}finally{await browser.close()}
