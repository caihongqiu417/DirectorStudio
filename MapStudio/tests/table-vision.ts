/** MAP_REPORTS contains table-import01. STUDY must be a fresh child directory.
 * CASES=a,b,c,d and MODES=text7,joint2,split2,split7 are optional comma-separated filters. */
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFile,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {isDeepStrictEqual as same} from 'node:util'
import {crc32,deflateSync,inflateSync} from 'node:zlib'
import {blank,nodeSchema,supportSurfaces,toSupport,type Compiled} from '../sdk/index.js'
import type {Mode} from './model-lab.js'

// Canvas PNGs in this experiment are non-interlaced, RGBA8, no colour tables.
// Decode actual pixels before reversing X. Keep the original files untouched.
const signature=Buffer.from('89504e470d0a1a0a','hex')
const sha=(data:Buffer)=>createHash('sha256').update(data).digest('hex')
function pixels(png:Buffer){
  assert.ok(png.subarray(0,8).equals(signature))
  const header=png.subarray(16,29)
  assert.deepEqual([...header.subarray(8)],[8,6,0,0,0])
  const width=header.readUInt32BE(),height=header.readUInt32BE(4)
  assert.ok(width&&height&&width*height<=4096**2)
  const parts:Buffer[]=[]
  for(let at=8;at<png.length;){
    const end=at+8+png.readUInt32BE(at),kind=png.toString('ascii',at+4,at+8)
    assert.equal(crc32(png.subarray(at+4,end)),png.readUInt32BE(end))
    if(kind==='IDAT')parts.push(png.subarray(at+8,end))
    else assert.ok(kind==='IHDR'||kind==='IEND')
    at=end+4
  }
  const stride=1+width*4,raw=inflateSync(Buffer.concat(parts),{maxOutputLength:stride*height})
  assert.equal(raw.length,stride*height)
  function paeth(a:number,b:number,c:number){
    const p=a+b-c,x=Math.abs(p-a),y=Math.abs(p-b),z=Math.abs(p-c)
    return x<=y&&x<=z?a:y<=z?b:c
  }
  for(let row=0;row<raw.length;row+=stride){
    const f=raw[row]
    assert.ok(f<=4)
    raw[row]=0
    for(let j=row+1;j<row+stride;j++){
      const l=j>row+4?raw[j-4]:0,t=row?raw[j-stride]:0,d=row&&j>row+4?raw[j-stride-4]:0
      raw[j]+=f===0?0:f===1?l:f===2?t:f===3?(l+t)>>1:paeth(l,t,d)
    }
  }
  return {width,height,stride,raw,header}
}
function reflected(png:Buffer){
  const {width,stride,raw,header}=pixels(png)
  const flip=(src:Buffer)=>{
    const dst=Buffer.alloc(src.length)
    for(let row=0;row<src.length;row+=stride)for(let x=0;x<width;x++){
      dst.writeUInt32LE(src.readUInt32LE(row+1+4*x),row+1+4*(width-1-x))
    }
    return dst
  }
  const chunk=(type:string,data:Buffer)=>{
    const out=Buffer.alloc(data.length+12)
    out.writeUInt32BE(data.length)
    out.write(type,4)
    data.copy(out,8)
    out.writeUInt32BE(crc32(out.subarray(4,-4)),out.length-4)
    return out
  }
  const mirrored=Buffer.concat([signature,chunk('IHDR',header),chunk('IDAT',deflateSync(flip(raw))),chunk('IEND',Buffer.alloc(0))])
  assert.ok(flip(pixels(mirrored).raw).equals(raw),'水平翻转两次未逐像素复原')
  return mirrored
}

// Evaluate the committed-looking preview, never the model's side labels.
// Attribute a misplacement to the wrong side only once, not as missing+extra.
const sides=['left','center','right']
function measure(site:Compiled,old:Compiled,target:string,expected:string[]){
  const prior=new Map(old.world.nodes.map(n=>[n.id,n]))
  const changes=old.world.nodes.filter(n=>!same(n,site.world.nodes.find(a=>a.id===n.id))).map(n=>n.id)
  const fields=(Object.keys(old.world) as (keyof typeof old.world)[]).filter(k=>k!=='nodes'&&!same(site.world[k],old.world[k]))
  const unchanged=same({...site.world,nodes:site.world.nodes.filter(n=>prior.has(n.id))},old.world)
  const table=old.byId.get(target)!,height=old.library.get('desk')!.height
  const [surface]=supportSurfaces(table,old.library)
  const mid=surface.center[0]*height,third=surface.width*height/6
  const placed=site.world.nodes.filter(n=>!prior.has(n.id)).map(n=>{
    const obj=site.byId.get(n.id),asset=n.body.kind==='prop'?n.body.asset:null
    const onTable=n.rest===target&&!!obj&&!!asset
    const x=onTable?toSupport(table,obj.position,old.library)[0]:null
    const side=x===null?null:x<mid-third?'left':x>mid+third?'right':'center'
    return {id:n.id,kind:n.body.kind,asset,rest:n.rest??null,onTable,x,side}
  })
  const actual=placed.filter(n=>n.onTable).sort((a,b)=>a.x!-b.x!)
  const order=actual.map(n=>n.asset)
  const ordered=same(order,expected)&&actual.every((n,i)=>!i||n.x!>actual[i-1].x!+1e-6)
  const spare=[...placed]
  const items=expected.map((asset,i)=>{
    const matches=spare.filter(n=>n.asset===asset)
    const hit=matches.find(n=>n.side===sides[i])??matches.find(n=>n.onTable)??matches[0]
    if(hit)spare.splice(spare.indexOf(hit),1)
    const status=!hit?'missing':!hit.onTable?'wrongHost':hit.side!==sides[i]?'wrongSide':'correct'
    return {asset,expectedSide:sides[i],count:matches.length,actual:hit??null,status}
  })
  const count=(status:string)=>items.filter(n=>n.status===status).length
  const correct=count('correct'),wrongHost=count('wrongHost'),wrongSide=count('wrongSide')
  return {pass:unchanged&&ordered&&correct===expected.length&&spare.length===0,
    unchanged,changes,fields,otherDeskUnchanged:changes.every(id=>id===target),
    order,ordered,sideBoundariesX:[mid-third,mid+third],correct,wrongHost,wrongSide,
    missing:count('missing'),extra:spare.length,extras:spare,items}
}

const cases=[
  {id:'a',front:true,mirror:false},{id:'b',front:true,mirror:true},
  {id:'c',front:false,mirror:false},{id:'d',front:false,mirror:true},
]
const selected=cases.filter(t=>!process.env.CASES||process.env.CASES.split(',').includes(t.id))
const modes=(['text7','joint2','split2','split7'] as Mode[]).filter(m=>!process.env.MODES||process.env.MODES.split(',').includes(m))
assert.ok(modes.length&&selected.length,'没有匹配的 MODES 或 CASES')
const study=process.env.STUDY??='table-vision-'+Date.now()
const {trial,root}=await import('./model-lab.js')
const out=join(root,study),inputs=new Map<string,{data:string,path:string,hash:string,sourceHash:string}>()
for(const {id,front,mirror} of selected){
  const path=join('table-import01',front?'12-front.png':'11-back.png')
  const source=await readFile(join(root,path)),png=mirror?reflected(source):source
  await writeFile(join(out,id+'.png'),png,{flag:'wx'})
  inputs.set(id,{path,data:'data:image/png;base64,'+png.toString('base64'),hash:sha(png),sourceHash:sha(source)})
}
const labels:Record<string,string>={vase:'瓷瓶',bowl:'木碗',jar:'水壶'}
for(const mode of modes)for(const {id,front,mirror} of selected){
  const {path,data,hash,sourceHash}=inputs.get(id)!
  const expected=['vase','bowl','jar']
  if(front===mirror)expected.reverse()
  const source=blank('陈列室',701,'gallery')
  source.nodes=['u','v'].map((key,i)=>nodeSchema.parse({
    id:key,name:'陈列桌',body:{kind:'prop',asset:'desk',height:.78},
    rotation:[0,127,0],position:[i*6-3,0,-1],
  }))
  // Keep the desk selection identical within each original/mirror pair.
  const target=front?'v':'u',text=mode==='text7'
  const request=text?'在所选桌子的左边、中间、右边分别摆上'+expected.map(k=>labels[k]).join('、')+'，各一件。不要添加下方家具。':
    '把图中台面上的三件东西照着画面从左到右，分别放在所选桌子的左边、中间、右边。不要添加下方家具。'
  const refs=text?[]:[{board:{id:'q',role:'view' as const,name:'参考',angle:''},image:data}]
  await trial({mode,id,source,request,refs,context:{scope:'arrange',selection:{ids:[target]}},
    goal:{path,mirror,hash,sourceHash,expected,target},
    evaluate:(site,old)=>measure(site,old,target,expected)})
}
