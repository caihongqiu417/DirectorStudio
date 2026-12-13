// From the project root, after npm ci --prefix MapStudio:
//   node StudioKit/avatars.build.mjs
//   node StudioKit/stance.test.mjs [--video]
// Set MAP_REPORTS to the output directory, ZAOJING_BROWSER to a local Chromium
// if necessary. --video requires ffmpeg with libx264 on PATH. The simulation
// uses the two bundled workbench actors, a fixed 30 Hz step and no network.
import {start,reports} from '../MapStudio/tests/driver.mjs'
import {fileURLToPath} from 'node:url'
import {resolve} from 'node:path'
import {writeFile} from 'node:fs/promises'
import {spawn} from 'node:child_process'
const base=fileURLToPath(new URL('../',import.meta.url))
const {page,browser,errors}=await start(1280,720)
let encoder,finish
try{
await page.route('http://127.0.0.1/**',route=>{
 const p=new URL(route.request().url()).pathname
 if(p==='/')return route.fulfill({contentType:'text/html',body:'<!doctype html><body style="margin:0"></body>'})
 const root=p.startsWith('/actors/')?'SkillStudio/public':p.startsWith('/app/')?'NpcSandbox':p.startsWith('/three.')?'MapStudio/node_modules/three/build':p.startsWith('/physics/')?'MapStudio':'StudioKit'
 return route.fulfill({path:resolve(base,root+p),contentType:p.endsWith('.js')||p.endsWith('.mjs')?'text/javascript':'application/octet-stream'})
})
await page.goto('http://127.0.0.1/')
await page.evaluate(async()=>{
 const T=await import('/three.module.js')
 const {actors}=await import('/avatars.js')
 const sample=async f=>new Uint8Array(await(await fetch('/showcase/'+f)).arrayBuffer())
 const scene=new T.Scene()
 const rigs=await actors(T,scene,await sample('performance.npc.json'),await sample('impact.skillproject'))
 Object.assign(window,{T,scene,rigs})
})
const recording=process.argv.includes('--video')
await page.evaluate(async()=>{
 const {createStance}=await import('/physics/actors/stance/index.mjs')
 const {createLocomotion}=await import('/physics/actors/locomotion/index.mjs')
 const {createStanceView}=await import('/stance-view.js')
 const stage={THREE:T,scene}
 let slope=.29,material='stone',water=null,wind={x:0,z:0}
 const surface=(x,z)=>({height:slope*x,normal:new T.Vector3(-slope,1,0).normalize(),material,water,snowDepth:.18,mudDepth:.13})
 const view=createStanceView(stage,{createStance,surface,windAt:()=>wind})
 const motors=rigs.map(()=>createLocomotion({surface,jumpSpeed:3.2}))
 const at=(i)=>({x:(i-.5)*1.32,z:0})
 const renderer=new T.WebGLRenderer({antialias:true,preserveDrawingBuffer:true})
 renderer.setSize(640,600)
 renderer.shadowMap.enabled=true
 renderer.shadowMap.type=T.PCFShadowMap
 const screen=document.createElement('canvas')
 screen.width=1280;screen.height=720
 document.body.append(screen)
 const ctx=screen.getContext('2d')
 const cam=new T.OrthographicCamera(-1.55,1.55,1.45,-1.45,.1,100)
 scene.background=new T.Color(0x546c79)
 scene.fog=new T.FogExp2(0x546c79,.043)
 const key=new T.DirectionalLight(0xffede3,3.1)
 key.position.set(-2.5,6,4.4);key.castShadow=true
 key.shadow.mapSize.set(1024,1024)
 Object.assign(key.shadow.camera,{left:-2.5,right:2.5,top:2.5,bottom:-2.5,near:.1,far:22})
 key.shadow.bias=-.00025
 scene.add(key,key.target,new T.HemisphereLight(0xd7f1ff,0xe6ced1,2.24))
 const rim=new T.DirectionalLight(0xddeeff,2.1)
 rim.position.set(2,3,-2);scene.add(rim)
 const floor=new T.Mesh(new T.PlaneGeometry(80,80).rotateX(-Math.PI/2),new T.MeshStandardMaterial({color:0x829391}))
 const grid=new T.GridHelper(80,160,0x566669,0x607277)
 grid.position.y=.001
 grid.material.transparent=true;grid.material.opacity=.32
 floor.receiveShadow=true
 const wet=new T.Mesh(floor.geometry,new T.MeshStandardMaterial({color:0x2d95ab,roughness:.46,opacity:.56,transparent:true,depthWrite:false}))
 scene.add(floor,grid,wet)
 for(const rig of rigs)rig.root.traverse(n=>{if(n.isMesh)n.castShadow=true})
 const bones=rigs.map(({root})=>{const a=[];root.traverse(n=>{if(n.isBone)a.push(n)});return a})
 const snap=()=>bones.flat().flatMap(n=>[...n.position.toArray(),...n.quaternion.toArray()])
 const diff=(a,b)=>Math.max(...a.map((v,i)=>Math.abs(v-b[i])))
 // Independent verification across all visible skinned vertices, not the
 // reduced support set in the solver. Split at the actor's lateral midline.
 const tracked=[]
 function gaps(track=false){
   return rigs.flatMap(({root})=>{
     const g=[Infinity,Infinity],v=new T.Vector3(),contact=[]
     root.traverseVisible(mesh=>{
       if(!mesh.isSkinnedMesh)return
       for(let j=0;j<mesh.geometry.attributes.position.count;j++){
         mesh.getVertexPosition(j,v).applyMatrix4(mesh.matrixWorld)
         const i=v.x>root.position.x?0:1
         if(v.y-slope*v.x<g[i]){
           g[i]=v.y-slope*v.x
           if(track)contact[i]={mesh,j,x:v.x,z:v.z}
         }
       }
     })
     if(track)tracked.push(...contact)
     return g
   })
 }
 const conditions={fps:30,frames:275,incline:Math.atan(.29)*180/Math.PI,headwind:10,crosswind:7,
   sprint:4.8,jumpSpeed:3.2,gravity:9.81,mudDepth:.13,snowDepth:.18,waterDepth:.48}
 const metrics={conditions,rigs:rigs.map(a=>a.root.children[0].name||a.name),static:[],support:[],maxReplayError:0,maxRestoreError:0,maxPositionError:0,examples:[]}
 const dt=1/30
 let previous=null
 function render(f,record){
   view.beforePose()
   if(previous)metrics.maxRestoreError=Math.max(metrics.maxRestoreError,diff(previous,snap()))
   const incline=f<47,launch=f===95
   slope=incline?.29:0
   if(f===0||f===47||f===150)motors.forEach((m,i)=>m.reset(at(i)))
   material=incline?'stone':f<150?'soil':f<190?'mud':f<230?'snow':'water'
   water=f<230?null:.48
   const speed=f<47?0:f<77?4.8:f<150?0:1.47
   wind=incline?{x:7,z:-10}:f>=150?{x:-2,z:-7}:{x:0,z:0}
   const events=[]
   const actors=rigs.map(({root,update},id)=>{
     const m=motors[id].step(dt,{z:1,speed,jump:launch})
     const {x,y,z,grounded,swimming,velocity}=m
     root.position.set(x,y,z)
     const action=velocity.z>.055?'walk':'idle'
     update(dt,action)
     events.push(...m.events.map(e=>({...e,id})))
     return {root,x,y,z,yaw:0,id,vx:velocity.x,vy:velocity.y,vz:velocity.z,grounded,swimming,action}
   })
   previous=snap()
   const z=actors[0].z
   key.position.z=z+4.4;key.target.position.z=z
   floor.rotation.z=grid.rotation.z=Math.atan(slope)
   floor.material.color.set({stone:0x819895,soil:0xb7a88e,mud:0x896a50,snow:0xe1ecff,water:0x70877d}[material])
   wet.visible=water!==null
   wet.position.y=water??0
   const rear=f>=150&&f<230
   cam.position.set(rear?-3.35:incline?2.2:3.35,incline?3.7:2.45,z+(rear?-6.5:6.5))
   cam.lookAt(0,1.03,z)
   if(record){
     renderer.render(scene,cam)
     ctx.drawImage(renderer.domElement,0,44)
   }
   view.step(dt,{actors,events})
   const measure=[22,36,45].includes(f)
   const before=measure?gaps():null
   view.draw()
   const first=snap()
   view.draw()
   metrics.maxReplayError=Math.max(metrics.maxReplayError,diff(first,snap()))
   const out=view.report()
   if(!first.every(Number.isFinite)||out.length!==2)throw Error('rig binding or nonfinite pose')
   for(const actor of actors)metrics.maxPositionError=Math.max(metrics.maxPositionError,actor.root.position.distanceTo(actor))
   if(measure)metrics.static.push({frame:f,before,after:gaps(f===22),ankleError:out.flatMap(r=>r.errors)})
   if(f>=22&&f<=45){
     const drift=tracked.map(({mesh,j,x,z})=>{
       const v=mesh.getVertexPosition(j,new T.Vector3()).applyMatrix4(mesh.matrixWorld)
       return Math.hypot(v.x-x,v.z-z)
     })
     metrics.support.push({frame:f,drift})
   }
   if([22,63,77,81,95,100,104,111,114,117,175,177,207,211,253,255].includes(f))
     metrics.examples.push({frame:f,material,events,motion:actors.map(({root,...state})=>state),out})
   if(record){
     renderer.render(scene,cam)
     ctx.drawImage(renderer.domElement,640,44)
     ctx.fillStyle='#14262d'
     ctx.fillRect(0,0,1280,44);ctx.fillRect(0,644,1280,76);ctx.fillRect(639,0,2,644)
     ctx.font='600 19px "Microsoft YaHei",sans-serif'
     ctx.fillStyle='#d8e6ea';ctx.fillText('基础动作',24,29)
     ctx.fillStyle='#82ead6';ctx.fillText('环境动作响应',664,29)
     const title=incline?'坡面支撑与逆风':f<95?'疾跑与急停':f<150?'起跳与落地':f<190?'泥地拔脚':f<230?'积雪抬腿':'涉水行走'
     ctx.font='16px "Microsoft YaHei", sans-serif'
     ctx.fillStyle='#bfd3db';ctx.fillText(title,1130,29)
     const condition=incline?'坡角 16.2°     逆风 10 m/s     侧风 7 m/s':
       f<95?'平地疾跑 4.8 m/s     第 77 帧松开移动键':
       f<150?'初速度 3.2 m/s     重力加速度 9.81 m/s²':
       (f<190?'泥层 13 cm':f<230?'雪层 18 cm':'水深 48 cm')+'     逆风 7 m/s'
     ctx.fillStyle='#e0f2f2'
     ctx.font='600 18px "Microsoft YaHei", sans-serif'
     ctx.fillText(condition,24,675)
     const p=out[0]
     const peak=kind=>(1e3*Math.max(...metrics.static.flatMap(r=>r[kind].map(Math.abs)))).toFixed(1)
     const response=incline&&metrics.static.length?
       '已测帧鞋底高度误差峰值     '+peak('before')+' → '+peak('after')+' mm':
       f<150?'躯干俯仰修正    '+(p.pitch*180/Math.PI).toFixed(1)+'°      骨盆下沉    '+Math.abs(p.pelvis*100).toFixed(1)+' cm':
       '脚掌高度修正      左  '+(p.feet[0].offset*100).toFixed(1)+' cm       右  '+(p.feet[1].offset*100).toFixed(1)+' cm'
     ctx.fillStyle='#82ead6';ctx.fillText(response,664,675)
     ctx.fillStyle='#bcd0d4'
     ctx.font='14px "Microsoft YaHei", sans-serif'
     ctx.fillText('动作测试场    /    '+(rear?'背面':'正面')+'    /    同一动作与镜头    /    30 帧每秒',24,704)
     ctx.fillText(incline&&metrics.static.length?'两位演员的鞋底顶点与坡面垂直间距':'绿衣演员的姿态增量',664,704)
     ctx.fillText('帧 '+String(f).padStart(3,'0')+'     '+(f/30).toFixed(2)+' s',1130,704)
     ctx.fillStyle='#44c4ad';ctx.fillRect(0,716,1280*(f+1)/275,4)
     return screen.toDataURL('image/jpeg',.94).split(',')[1]
   }
 }
 function done(){
   view.setEnabled(false)
   if(view.enabled||view.report().length||diff(previous,snap())>1e-6)throw Error('toggle failed')
   view.setEnabled(true)
   view.reset()
   view.dispose()
   rigs.forEach(r=>r.dispose());renderer.dispose()
   return metrics
 }
 Object.assign(window,{render,done})
})
const directory=reports
if(recording){
 encoder=spawn('ffmpeg',['-loglevel','error','-y','-f','image2pipe','-c:v','mjpeg','-r','30','-i','pipe:0',
   '-vf','scale=in_range=full:out_range=tv:in_color_matrix=bt601:out_color_matrix=bt709,format=yuv420p',
   '-colorspace','bt709','-color_range','tv','-c:v','libx264','-preset','fast','-crf','17','-movflags','+faststart',
   resolve(directory,'stance.mp4')],{windowsHide:true,stdio:['pipe','ignore','inherit']})
 finish=new Promise((ok,bad)=>{encoder.once('exit',code=>code?bad(Error('ffmpeg '+code)):ok());encoder.once('error',bad)})
}
for(let f=0;f<275;f++){
 const data=await page.evaluate(([f,r])=>render(f,r),[f,recording])
 if(data){
   const jpg=Buffer.from(data,'base64')
   if([22,68,81,104,117,177,207,255].includes(f))await writeFile(resolve(directory,'frame-'+f+'.jpg'),jpg)
   await new Promise((ok,bad)=>encoder.stdin.write(jpg,error=>error?bad(error):ok()))
 }
}
if(recording){encoder.stdin.end();await finish}
const metrics=await page.evaluate(()=>done())
await writeFile(resolve(directory,'stance.json'),JSON.stringify(metrics,null,2))
const drift=Math.max(...metrics.support.flatMap(s=>s.drift))
console.log(JSON.stringify({...metrics,support:undefined,maxSupportDrift:drift,examples:undefined},null,1))
const worst=Math.max(...metrics.static.flatMap(frame=>frame.after.map(Math.abs)))
if(!Number.isFinite(worst+drift)||worst>.01||drift>.008||metrics.maxReplayError>1e-6||metrics.maxRestoreError>1e-6||metrics.maxPositionError>1e-6)
 throw Error('stand or restoration error '+worst)
const pose=f=>metrics.examples.find(e=>e.frame===f).out[0]
if(!(pose(63).pitch>0&&pose(81).pitch<0&&pose(104).feet[0].offset>.03&&pose(117).impact>.1&&
   pose(175).resistance>0&&pose(211).resistance>0&&pose(255).resistance>0))throw Error('missing response')
console.log('PASS body response and dual-rig playback',directory)
if(errors.length)throw Error(errors.join('\n'))
}finally{
 if(encoder?.exitCode===null)encoder.stdin.end()
 await browser.close()
}
