import {strict as assert} from 'node:assert'
import {test} from 'node:test'
import {Vector3} from 'three'
import {compile} from '../sdk/compiler.js'
import {blank} from '../sdk/model.js'

// ez-tree loads its atlases on import. Stub only the image and canvas handoff.
// Geometry, presets, variant seeds and metre normalisation use the real loader.
function image(){
  const events=new Map<string,()=>void>()
  return {
    width:1,height:1,async decode(){},
    addEventListener(name:string,fn:()=>void){events.set(name,fn)},
    removeEventListener(name:string){events.delete(name)},
    set src(_url:string){events.get('load')?.call(this)},
  }
}

test('tree prototypes pivot about the trunk root, with no buried branches or leaves',async t=>{
  const previous=Object.getOwnPropertyDescriptor(globalThis,'document')
  const pixels={data:new Uint8ClampedArray([255,255,255,255])}
  Object.defineProperty(globalThis,'document',{configurable:true,value:{
    createElementNS:image,
    createElement:()=>({getContext:()=>({drawImage(){},getImageData:()=>pixels,putImageData(){}})}),
  }})
  try{
    const {Models}=await import('../renderer/library.js')
    const models=new Models({value:0}),media=new Map<string,Blob>()
    const errors:string[]=[],epsilon=2e-6
    let seen=0,maxHorizontal=0,maxVertical=0,maxHeightError=0,lowestLeaf=Infinity,lowestBark=Infinity
    try{
      for(const season of ['summer','winter'] as const){
        const world=blank()
        world.sky.season=season
        const site=compile(world)
        const trees=[...site.library.values()].filter(i=>i.category==='树木'&&i.source==='procedural')
        assert.ok(trees.length>=8)
        for(const item of trees)for(let variant=0;variant<3;variant++){
          const label=[item.id,variant,season].join('/')
          const {parts}=await models.get(site,media,item.id,variant)
          const bark=parts.find(p=>p.material.name==='bark')
          const leaves=parts.find(p=>p.material.name==='leaf')
          assert.ok(bark&&leaves,label)
          // The eighth vertex repeats the first for the bark UV seam.
          const p=bark.geometry.attributes.position
          const ring=Array.from({length:7},(_,i)=>new Vector3().fromBufferAttribute(p,i))
          assert.equal(new Set(ring.map(v=>v.toArray().join(','))).size,7,label)
          const root=ring.reduce((sum,v)=>sum.add(v),new Vector3()).divideScalar(7)
          if(!(root.length()<=epsilon&&ring.every(v=>Math.abs(v.y)<=epsilon)))
            errors.push(label+' trunk base '+root.toArray())
          maxHorizontal=Math.max(maxHorizontal,Math.hypot(root.x,root.z))
          maxVertical=Math.max(maxVertical,Math.abs(root.y))
          let top=-Infinity
          for(const {geometry,material} of [bark,leaves]){
            const pos=geometry.attributes.position
            assert.ok(pos.count>0,label)
            let low=Infinity
            for(let i=0;i<pos.count;i++){
              const y=pos.getY(i)
              low=Math.min(low,y)
              top=Math.max(top,y)
            }
            if(!(low>=-epsilon))errors.push(label+' '+material.name+' minimum '+low)
            if(geometry===bark.geometry)lowestBark=Math.min(lowestBark,low)
            else lowestLeaf=Math.min(lowestLeaf,low)
          }
          const height=top-root.y,error=Math.abs(height-item.height)
          if(!(error<=epsilon))errors.push(label+' height '+height+' expected '+item.height)
          maxHeightError=Math.max(maxHeightError,error)
          seen++
        }
      }
    }finally{await models.dispose()}
    t.diagnostic(JSON.stringify({seen,maxHorizontal,maxVertical,maxHeightError,lowestBark,lowestLeaf}))
    assert.equal(errors.length,0,errors.join('\n'))
  }finally{
    if(previous)Object.defineProperty(globalThis,'document',previous)
    else Reflect.deleteProperty(globalThis,'document')
  }
})
