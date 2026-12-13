import {mkdirSync, writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {strToU8,zipSync} from 'fflate'
import {chromium} from 'playwright-core'
import {blank,compile,walk,dist,horizontal} from '../../sdk/index.ts'
import {AssemblyBook,buildAssembly,walkingSite} from '../../sdk/assembly/index.ts'
import {serve} from './serve.mjs'
import assert from 'node:assert/strict'

const out=join(process.env.ASSEMBLY_REVIEW||join(process.env.USERPROFILE,'Documents','ZaojingReview','Assembly'),'gallery-'+Date.now())
mkdirSync(out,{recursive:true})
console.log(out)
process.env.TMP=process.env.TEMP=out
const shots=[]
function example(file,title,produce){
  const book=new AssemblyBook(blank(title))
  const groups=[]
  function review(value,label){
    const proposal=book.stage(value,label)
    assert.equal(book.session.preview,proposal)
    assert.ok(proposal.diff.added.length)
    book.session.approve(proposal.id)
  }
  function make(points,options,closed=false){
    const result=buildAssembly(compile(book.session.world),{points,closed},options)
    review(result,'拼造型')
    groups.push(result)
  }
  const add=nodes=>review(nodes.map(node=>({op:'insert',node})),'地貌与物件')
  const verify=produce(make,add)
  const {world,manifest}=book.save()
  if(verify)verify(walkingSite(compile(world),groups))
  const path=join(out,file+'.zaojing')
  writeFileSync(path,zipSync({'world.json':strToU8(JSON.stringify(world)),'assemblies.json':strToU8(JSON.stringify(manifest))}))
  shots.push({file,title,path,parts:world.nodes.length,groups:groups.length})
}
const prop=(asset,id,x,z,yaw=0)=>({id,name:id,position:[x,0,z],rotation:[0,yaw,0],body:{kind:'prop',asset}})
example('court','三面回廊',(make,add)=>{
  make([[-10,8],[10,8],[10,-8],[-10,-8]],{height:2.6,thickness:.34,surface:'ashlar',trim:'wood',tiles:'terracotta',
    openings:[{edge:'p0',t:.5,width:2.4,height:2.25}]},true)
  make([[-7,5],[-7,-5],[7,-5],[7,5]],{kind:'corridor',width:3.5,height:3.2,lift:.16,trim:'vermillion',tiles:'roof',surface:'board',smooth:.83})
  add([prop('statue','sculpture',0,-1.5),prop('bench','benchL',-3,1,70),prop('bench','benchR',3,1,-70),
    prop('vase','porcelain',-1,-1),prop('shrub','bush',1,-1)])
  return site=>assert.ok(dist(horizontal(walk(site,[0,0,10],0,-6)),[0,4])<1e-5)
})
example('ledge','沿崖栈道',(make,add)=>{
  const ledge=[[-16,-5],[-6,-4],[3,-1],[15,-1]]
  add([{name:'崖岸',id:'bank',body:{kind:'patch',mode:'raise',area:[...ledge,[18,-12],[-16,-12]],amount:6,fade:1.5}},
    prop('boulder','rock',-9,-7),prop('rocks','stones',8,-4),prop('boulder','boulder',-1,4)])
  make([[-14,-2],[-6,-1],[3,2],[14,2]],{kind:'deck',smooth:.7,width:3,roof:false,trim:'wood',surface:'board',rise:2,lift:2.5})
})
example('cross','上下通行',(make,add)=>{
  make([[-13,0],[13,0]],{kind:'deck',width:3.2,lift:2.6,bay:5.2,rise:1,trim:'rust',surface:'metal',roof:false})
  make([[0,-10],[0,9]],{kind:'deck',surface:'paving',trim:'cement',width:3.2,lift:.14,roof:false})
  add([prop('sign','stand',3,6),prop('barrier','barrier',4,6)])
  return site=>{
    assert.ok(dist(horizontal(walk(site,[0,.14,-9],0,17)),[0,8])<1e-5)
    assert.ok(dist(horizontal(walk(site,[-13,2.6,0],26,0)),[13,0])<1e-5)
  }
})
example('arc','弯曲回廊',(make,add)=>{
  make([[-13,4],[-8,-5],[2,-5],[10,3],[14,2]],{kind:'corridor',width:3.2,height:3.1,smooth:1,lift:.2,
    bay:3,surface:'paving',trim:'vermillion',tiles:'roof'})
  add([prop('bench','bench',0,2),prop('vase','vase',1.5,1.5),prop('rocks','stones',-3,3)])
})
example('solid','凹形展台',(make,add)=>{
  make([[-6,-3],[5,-3],[5,3],[2,3],[2,0],[-2,0],[-2,3],[-6,3]],{kind:'solid',height:.75,
    levels:2,surface:'brick',tiles:'paving'},true)
})
const server=await serve()
let browser
try{
  browser=await chromium.launch({executablePath:process.env.ZAOJING_BROWSER||'C:/Program Files/Google/Chrome/Application/chrome.exe',
    args:['--disable-gpu','--use-angle=swiftshader','--enable-unsafe-swiftshader']})
  const page=await browser.newPage({viewport:{width:1600,height:1000}})
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text())})
  await page.goto(server.url)
  for(const shot of shots){
    console.log(shot)
    await page.locator('input[type=file]').setInputFiles(shot.path)
    await page.getByText('已打开 · '+shot.title,{exact:true}).or(page.locator('.error')).waitFor()
    if(await page.locator('.error').count())throw Error(await page.locator('.error').innerText())
    await page.waitForSelector('canvas[data-state="ready"]')
    for(const [name,mode] of [['看全','fit'],['背面','back']]){
      await page.getByRole('button',{name,exact:true}).click()
      await page.waitForTimeout(650)
      await page.screenshot({path:join(out,shot.file+'-'+mode+'.jpg'),quality:95})
    }
  }
  assert.deepEqual(errors,[])
  writeFileSync(join(out,'index.json'),JSON.stringify(shots,null,2))
}finally{await browser?.close();await server.close()}
