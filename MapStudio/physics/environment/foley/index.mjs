// Pure contact-to-sound model. Metres, seconds, Y up, yaw zero looks along +Z.
// A host can render the returned cues without an AudioContext or a scene graph.
const clamp=(v,a=0,b=1)=>Math.max(a,Math.min(b,v))
const num=(v,d=0)=>Number.isFinite(v)?v:d
const point=p=>Number.isFinite(p?.x)&&Number.isFinite(p?.z)
const distance=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z)
const names=new Map()
for(const [key,aliases] of Object.entries({
  soil:'dirt earth ground clay 泥土 土地',stone:'rock slate paving ashlar plaster vermillion roof terracotta brick cement asphalt tile brickwork concrete 石板 岩石 石头 砖',
  wood:'board bark plank timber 木板 木头',metal:'rust bronze steel glass 金属',gravel:'pebbles scree 碎石',
  grass:'meadow moss lawn turf 草 草地',leaves:'leaf foliage litter 落叶 树叶',snow:'powder 雪 雪地',
  sand:'dune beach 沙 沙地',mud:'silt 泥 泥地',cloth:'canvas carpet 布',water:'puddle 水 浅水'
}))for(const s of [key,...aliases.split(' ')])names.set(s,key)

function ground(site,aliases){
  const raw=site?.material??site?.kind??'soil'
  const id=String(raw?.id??raw).trim().toLowerCase()
  const name=Object.hasOwn(aliases,id)?aliases[id]:id
  const material=names.get(name)??'soil'
  const height=num(site?.height,num(site?.floor,num(site)))
  const water=site?.water,level=num(water?.y,num(water?.height,num(water,height)))
  const depth=Math.max(0,num(water?.depth,water===true ? .08:level-height))
  return {material,height,depth:material==='water'?Math.max(depth,.05):depth,
    vegetation:clamp(num(site?.vegetation,material==='grass' ? .38:0))}
}

const priority={land:4,splash:3,jump:2,step:1}
const defaults={steps:1,brush:1,water:1,impacts:1,wind:1,rain:1,range:28,
  stepLength:.6875,occlusion:1,materials:{}}

/**
 * @typedef {{x:number,z:number,y?:number}} Point
 * @typedef {Point & {id?:string|number, yaw?:number, grounded?:boolean, vx?:number, vy?:number, vz?:number, feet?:(Point & {grounded?:boolean,contact?:boolean})[]|null}} Actor
 * @typedef {{steps?:number,brush?:number,water?:number,impacts?:number,wind?:number,rain?:number,range?:number,stepLength?:number,occlusion?:number,materials?:Record<string,string>}} Rules
 * @typedef {{height?:number, material?:string, water?:number|boolean|{y?:number,height?:number,depth?:number}|null, vegetation?:number}} Site
 * @param {{surface?:(x:number,z:number)=>Site|number|null, occluded?:(ear:Point,source:Point)=>boolean|number, seed?:number, rules?:Rules}} [options]
 */
export function createFoley({surface=()=>null,occluded,seed=347,rules={}}={}){
  const mix={...defaults}
  /** @param {Rules} [values] */
  function setRules(values={}){
    for(const key of Object.keys(defaults)){
      if(key==='materials'){
        if(values.materials)mix.materials={...values.materials}
      }else if(Number.isFinite(values[key])){
        mix[key]=key==='range'?clamp(values[key],2,120):key==='stepLength'?
          clamp(values[key],.2,2):clamp(values[key],0,key==='occlusion'?1:2)
      }
    }
  }
  setRules(rules)
  let states=new Map(),lastHits=new Map(),time=0,randomState=seed>>>0
  const random=()=>{randomState=(Math.imul(1664525,randomState)+1013904223)>>>0;return randomState/4294967296}
  const siteAt=(x,z)=>ground(surface(x,z),mix.materials)
  function reset(){states.clear();lastHits.clear();time=0;randomState=seed>>>0}

  /**
   * @param {number} dt Elapsed seconds in a physics step.
   * @param {{actors?:Actor[],hits?:(Point & {id?:number|string,radius?:number,strength?:number})[],events?:Array<{type:string,[key:string]:any}>,weather?:{rain?:number,snow?:number},wind?:{x:number,y?:number,z:number},listener?:Point & {yaw?:number}}} [input]
   */
  function step(dt,{actors=[],hits=[],events=[],weather={},wind={},listener}={}){
    /** @type {Array<{type:'step'|'jump'|'land'|'splash'|'brush'|'hit',actorId:string|number,x:number,y:number,z:number,material:string,depth:number,gain:number,pan:number,cutoff:number,pitch:number,variant:number}>} */
    const cues=[]
    if(!Number.isFinite(dt)||dt<=0)return {cues,wind:0,rain:0,pan:0}
    dt=Math.min(.25,dt)
    time+=dt
    const hero=actors[0],ear=point(listener)?listener:point(hero)?hero:{x:0,y:0,z:0}
    const head={x:ear.x,y:num(ear.y)+(ear===listener?0:1.48),z:ear.z}
    const yaw=num(listener?.yaw,num(hero?.yaw)),rx=-Math.cos(yaw),rz=Math.sin(yaw)
    const wx=num(wind?.x),wz=num(wind?.z),air=Math.hypot(wx,num(wind?.y),wz)
    const snow=clamp(num(weather?.snow)),rain=clamp(num(weather?.rain))
    const frame={cues,wind:mix.wind*clamp(air/11)*(1-.24*snow),
      rain:mix.rain*rain,pan:clamp((wx*rx+wz*rz)/Math.max(air,1),-1,1)*.36}

    function emit(type,p,site,amount,actorId){
      if(amount<=0||cues.length>=24)return
      const dx=p.x-head.x,dz=p.z-head.z,dy=num(p.y,site.height)+.14-head.y
      const d=Math.hypot(dx,dy,dz),range=mix.range*(type==='hit'?1.7:1)
      if(d>=range)return
      const side=(dx*rx+dz*rz)/Math.max(1.25,Math.hypot(dx,dz))
      const target={x:p.x,y:head.y+dy,z:p.z}
      let block=0
      if(mix.occlusion&&Math.hypot(dx,dz)>1.2){
        if(occluded)block=clamp(Number(occluded(head,target))||0)
        for(let j=1;j<=5&&block<1;j++){
          const t=j/6,s=surface(head.x+t*dx,head.z+t*dz)
          const top=num(s?.height,num(s?.floor,num(s,-Infinity)))
          block=Math.max(block,clamp((top-head.y-t*dy+.03)/.28))
        }
      }
      block*=mix.occlusion
      const gain=amount*(1-.65*block)*(1-(d/range)**2)**2/(1+Math.max(0,d-1.6)*.25)
      if(gain<.004)return
      cues.push({type,actorId,x:p.x,y:target.y-.14,z:p.z,material:site.material,
        depth:site.depth,gain,pan:side*.88,cutoff:Math.max(550,16500*Math.exp(-.045*d-2.45*block)),
        pitch:(.934+.132*random())*num(p.pitch,1),variant:Math.floor(random()*4)})
    }

    // An explicit contact replaces gait inference. Coalesce a water entry and a
    // landing into the same impact, even when the two systems report in reverse order.
    const contacts=new Map(),active=actors.slice(0,32).filter(point)
    const ids=active.map((a,i)=>a.id??i)
    for(const e of events){
      if(!Object.hasOwn(priority,e?.type))continue
      const pos=point(e)?e:point(e.position)?e.position:e.foot
      let id=e.actorId??e.actor?.id??e.actor??(ids.includes(e.id)?e.id:undefined)
      if(id==null&&active.length){
        let nearest=0
        if(point(pos))for(let i=1;i<active.length;i++)if(distance(active[i],pos)<distance(active[nearest],pos))nearest=i
        id=ids[nearest]
      }
      const key=id??e.id??('source:'+contacts.size),old=contacts.get(key)
      const item={...e,pos:point(pos)?pos:null,wet:e.type==='splash'||!!old?.wet}
      if(old&&priority[old.type]>priority[e.type])old.wet=item.wet
      else contacts.set(key,item)
    }
    function strike(id,p,site,type,speed,energy,wet){
      const scale=clamp(energy,0,2)
      if(type!=='splash'){
        const weight=type==='land'?1.38:type==='jump' ? .48:.64+.42*clamp(speed/4)
        emit(type,p,site,scale*mix.steps*weight*(site.depth>.01 ? .63:1),id)
      }
      if(wet||site.depth>.008||type==='splash'){
        const power=.53+.4*clamp(site.depth/.24)+.18*clamp(speed/4)
        emit('splash',p,site,scale*mix.water*power*(type==='jump' ? .53:1),id)
      }
    }
    const next=new Map()
    for(let i=0;i<active.length;i++){
      const a=active[i],id=ids[i],e=contacts.get(id)
      contacts.delete(id)
      if(distance(head,a)>mix.range+1)continue
      const prev=states.get(id),travel=prev?distance(prev,a):0
      const old=travel<=Math.max(.6,dt*14)?prev:null
      const speed=old?travel/dt:Math.hypot(num(a.vx),num(a.vz))
      const y=num(a.y),vy=num(a.vy,old?(y-old.y)/dt:0)
      const grounded=a.grounded??(y<=siteAt(a.x,a.z).height+.08)
      const state={x:a.x,y,z:a.z,grounded,vy,side:old?.side??1,
        phase:old?.phase ?? .55,brush:old?.brush??0,last:old?.last??-Infinity,
        lastType:old?.lastType,feet:[]}
      next.set(id,state)
      const moved=old&&grounded&&old.grounded&&speed>.095
      let foot
      for(const f of Array.isArray(a.feet)?a.feet:[]){
        if(!point(f))continue
        const k=state.feet.length
        const down=f.grounded??f.contact??(num(f.y,y)-siteAt(f.x,f.z).height<.065)
        state.feet.push(!!down)
        if(down&&old?.feet[k]===false)foot=f
        if(k===7)break
      }
      if(moved){
        const stride=mix.stepLength*(1+clamp((speed-2.65)/4)*1.12)
        state.phase+=travel/stride
        state.brush+=travel
      }
      let type=e?.type
      if(!type&&old){
        if(grounded&&!old.grounded&&old.vy<-.42)type='land'
        else if(!grounded&&old.grounded&&vy>.6)type='jump'
        else if(moved&&(foot||state.phase>=1))type='step'
      }
      const transition=(type==='jump'||type==='land')&&state.lastType!==type
      if(type&&(transition||time-state.last>.135)){
        const side=state.side*.108,yaw=num(a.yaw)
        const p=e?.pos??foot??{x:a.x+side*Math.cos(yaw),y,z:a.z-side*Math.sin(yaw)}
        const site=siteAt(p.x,p.z)
        const energy=type==='land'?clamp(Math.abs(num(e?.impactSpeed,old?.vy??-3))*.15+.63,.75,1.62):1
        strike(id,p,site,type,num(e?.speed,speed),num(e?.strength,energy),e?.wet)
        state.last=time;state.lastType=type;state.side*=-1
        state.phase=type==='step'&&!e&&!foot?state.phase%1:0
      }
      if(moved&&state.brush>=.44){
        const site=siteAt(a.x,a.z)
        if(site.vegetation>.04&&site.depth<.1)
          emit('brush',{x:a.x,y:y+.3,z:a.z},site,mix.brush*site.vegetation*(.27+.56*clamp(speed/3.8)),id)
        state.brush%=.44
      }
    }
    states=next
    for(const [id,e] of contacts)if(e.pos)
      strike(id,e.pos,siteAt(e.pos.x,e.pos.z),e.type,num(e.speed,1),num(e.strength,1),e.wet)

    const seen=new Map()
    for(const h of hits){
      if(!point(h)||distance(h,head)>mix.range*1.7)continue
      const prior=seen.get(h.id)??lastHits.get(h.id)
      if(h.id!=null)seen.set(h.id,{x:h.x,z:h.z})
      if(prior&&distance(prior,h)<.16)continue
      const strength=clamp(num(h.strength,1),0,3)
      const radius=clamp(num(h.radius,.8),.05,8)
      const site=siteAt(h.x,h.z)
      const amount=mix.impacts*Math.sqrt(strength)*(.78+.22*Math.sqrt(radius))
      emit('hit',{...h,pitch:clamp(1.1-.13*radius,.65,1.1)},site,amount,h.id)
      if(site.depth>.008&&num(h.y,site.height)-radius<site.height+site.depth)
        emit('splash',h,site,amount*mix.water,h.id)
      if(seen.size>=64||cues.length>=24)break
    }
    lastHits=seen
    return frame
  }
  return {step,reset,setRules,dispose:reset,get time(){return time}}
}
