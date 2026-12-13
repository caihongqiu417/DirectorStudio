/** Shared contact rules. Metres, seconds, +Y up. Rules are data, never evaluated scripts. */
const materials=['grass','snow','mud','ice','sand','soil','stone','wood','water']
const effects=['gust','snow','ice','wet','dry','dust','wave','leaves','melt']
const events=['step','land','sprint','cast','hit','enter']
const clamp=(n,min,max)=>Math.max(min,Math.min(max,n))
const choice=(v,values,key)=>{
  if(!values.includes(v))throw Error('未知'+key+'选项')
  return v
}
function number(value,min,max,key){
  if(!Number.isFinite(value)||value<min||value>max)throw Error(key+'超出允许范围')
  return value
}
const idOf=id=>{if(typeof id!=='string'||id.length>256)throw Error('无效的对象编号');return id}
export function interactionSettings(raw={}){
  if(!raw||typeof raw!=='object'||Array.isArray(raw))throw Error('无效的环境设置')
  const {weather='auto',speed=3,angle=55,volume=.52,surface='auto',spawn=null,rules=[],procedural=true}=raw
  if(typeof procedural!=='boolean')throw Error('请指定是否启用姿态响应')
  if(!Array.isArray(rules)||rules.length>12)throw Error('每份工程最多 12 条环境规则')
  return {
    procedural,weather:choice(weather,['auto','clear','snow','rain','wind','fog'],'天气'),
    surface:choice(surface,['auto','grass','snow','mud','ice','sand','soil','stone'],'地面'),
    speed:number(speed,0,20,'风速'),angle:number(angle,0,360,'风向'),volume:number(volume,0,1,'音量'),
    spawn:spawn==null?null:{x:number(spawn.x,-1e6,1e6,'出生点 X'),z:number(spawn.z,-1e6,1e6,'出生点 Z'),
      yaw:number(spawn.yaw,-1e6,1e6,'朝向'),worldId:idOf(spawn.worldId??'')},
    rules:rules.map(r=>({
      when:choice(r.when,events,'触发'),on:choice(r.on,['any',...materials],'材料'),
      effect:choice(r.effect,effects,'响应'),skillId:idOf(r.skillId??''),
      radius:number(r.radius,.3,12,'作用半径'),strength:number(r.strength,.1,3,'强度'),
      duration:number(r.duration,.25,30,'持续时间')
    }))
  }
}
const aliases={meadow:'grass',grass:'grass',forest:'grass',moss:'grass',soil:'soil',dirt:'soil',
  clay:'mud',sand:'sand',snow:'snow',ice:'ice',wood:'wood',plank:'wood',mud:'mud',water:'water'}
export const contactMaterial=id=>typeof id==='string'&&Object.hasOwn(aliases,id)?aliases[id]:'stone'
const response={snow:{friction:.58},mud:{friction:.45},sand:{friction:.65},ice:{friction:.045}}
const defaultEffects={grass:'leaves',snow:'gust',water:'wave',sand:'dust',soil:'dust',mud:'wet',stone:'gust',wood:'gust',ice:'gust'}
export function createResponses(options={}){
  const source=options.surface
  if(typeof source!=='function')throw Error('请提供场景表面采样函数')
  let config,weather,zones=[],serial=0
  const previous=new Map()
  function reset(){zones=[];serial=0;previous.clear()}
  function configure(next){
    config=interactionSettings(next)
    const rain=config.weather==='rain'?1:0,snow=config.weather==='snow'?1:0
    const wind=config.speed*(config.weather==='wind'?1.65:1)
    const a=config.angle*Math.PI/180
    weather={rain,snow,temperature:snow?-5:rain?12:19,wind:[wind*Math.sin(a),wind*Math.cos(a)],
      leaves:config.weather==='wind'?1:.34,dust:rain||snow?0:.2}
    reset()
  }
  configure(options.config)
  function surface(x,z,y){
    const raw=source(x,z,y)
    const base=contactMaterial(raw.material)
    let material=config.surface==='auto'?base:config.surface
    let wetness=weather.rain
    const water=Number.isFinite(raw.water)?raw.water:null
    const flooded=water!==null&&water>raw.height+.005
    if(config.surface==='auto'){
      if(weather.snow&&(!Number.isFinite(raw.ceiling)||raw.ceiling-raw.height>15))material='snow'
      else if(weather.rain&&base==='soil')material='mud'
    }
    if(flooded&&material!=='ice')material='water'
    for(const zone of zones){
      if((zone.x-x)**2+(zone.z-z)**2>zone.radius**2)continue
      switch(zone.effect){
        case 'ice':material='ice';break
        case 'snow':material=flooded?'ice':'snow';break
        case 'wet':wetness=1;if(['soil','sand'].includes(material))material='mud';break
        case 'dry':wetness=0;if(material==='mud')material='soil';break
        case 'melt':material=flooded?'water':['snow','ice'].includes(base)?'mud':base;wetness=1;break
      }
    }
    const frozen=material==='ice'&&flooded
    return {...raw,rawMaterial:raw.material,material,kind:material,wetness,
      water:frozen?null:water,height:frozen?water:raw.height,
      friction:response[material]?.friction??(wetness>.3?.64:raw.friction),
      vegetation:material==='grass'?Math.max(.24,raw.vegetation||0):raw.vegetation}
  }
  function windAt(x,y,z,ambient){
    let vx=ambient.x,vy=ambient.y,vz=ambient.z
    for(const q of zones){
      if(q.effect!=='gust')continue
      const dx=x-q.x,dz=z-q.z,d=Math.hypot(dx,dz)
      const f=clamp(1-d/q.radius,0,1)*(1-q.age/q.duration)*q.strength
      vx+=14*f*dx/(d+.15);vz+=14*f*dz/(d+.15);vy+=3*f
    }
    return {x:vx,y:vy,z:vz,stir:ambient.stir??0}
  }
  function step(dt,{actors=[],events:queue=[]}={}){
    number(dt,0,1,'模拟步长')
    zones=zones.filter(q=>(q.age+=dt)<q.duration)
    const hits=[],events=[...queue],created=[]
    for(const actor of actors){
      const prev=previous.get(actor.id),site=surface(actor.x,actor.z,actor.y)
      let stride=prev?.distance??0
      if(prev&&actor.grounded!==false){
        const distance=Math.hypot(actor.x-prev.x,actor.z-prev.z)
        stride+=Math.min(.6,distance)
        if(stride>=.72){
          stride%=.72
          events.push({...actor,type:'step'})
          if(Math.hypot(actor.vx||0,actor.vz||0)>3.4)events.push({...actor,type:'sprint'})
        }
      }
      if(prev?.material!==site.material)events.push({...actor,type:'enter'})
      previous.set(actor.id,{x:actor.x,z:actor.z,distance:stride,material:site.material})
    }
    for(const e of events){
      if(!Number.isFinite(e.x)||!Number.isFinite(e.z))continue
      const s=surface(e.x,e.z,e.y)
      const rules=config.rules.filter(r=>r.when===e.type&&(r.on==='any'||r.on===s.material)&&
        (!r.skillId||r.skillId===e.skillId))
      if(!rules.length&&['hit','land','cast'].includes(e.type)){
        const land=e.type==='land'
        rules.push({effect:e.type==='cast'?'gust':defaultEffects[s.material]??'gust',
          strength:land?.5:clamp(e.power??1,.2,2),radius:land?.8:clamp(e.radius??1.7,.6,4),duration:land?.55:1.15})
      }
      for(const rule of rules){
        const q={id:++serial,age:0,event:e.type,x:e.x,z:e.z,y:Math.max(s.height,s.water??-Infinity),...rule}
        if(zones.length>=64)zones.shift()
        zones.push(q);created.push(q)
        hits.push({id:'env-'+q.id,x:q.x,y:q.y,z:q.z,radius:q.radius,strength:q.strength,effect:q.effect})
      }
    }
    return {zones,created,hits,weather}
  }
  return {surface,windAt,step,reset,configure,get config(){return interactionSettings(config)},
    get zones(){return zones},get weather(){return weather}}
}
