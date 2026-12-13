import {test} from 'node:test'
import assert from 'node:assert/strict'
import {PerspectiveCamera,Vector3} from 'three'
import {bindReports,choreograph,directTake,driveContacts} from '../sdk/director.mjs'
import {performanceAt} from '../sdk/performance.mjs'
import {groupShot} from '../app/cinema.mjs'

const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-8,a+' != '+b)
function make(count=4){
  const cast=['west','north','south','east'].slice(0,count).map(id=>({id}))
  const roles=[[0,1],[1,0],[2,0],[0,2],[count-1,1],[1,count-1]]
  const cues=roles.map(([a,b],i)=>({
    actor:cast[a].id,target:cast[b].id,frame:i*81,frames:81,
    action:i?'speak':'approach',text:['让一下！','等一下！','要走了吗？','明早走。','今晚还有车吗？','末班已经开走了。'][i],
    pcm:Buffer.alloc(65*1600,32).toString('base64')
  }))
  return directTake({cast,cues,fps:30,frames:cues.length*81})
}

test('听者怔住后转向第三人，接戏近景在两种站距都连续，后镜可改 wide',()=>{
  const take=make(),q=take.cues[2],answer=take.cues[3]
  q.reaction='stunned'
  q.text='那是留给你的。'
  answer.target=take.cast[1].id
  for(const spread of [1,1.22]){
    let prev
    for(let f=answer.frame-25;f<answer.frame+55;f++){
      const s=shot(take,f,'auto',spread)
      assert.deepEqual(s.indices,[0])
      if(prev)assert.ok(s.position.distanceTo(prev)<.06)
      prev=s.position
    }
  }
  answer.camera='wide'
  assert.equal(shot(take,answer.frame).indices.length,4)
})

test('走近一步的高度与实际可走距离一致，短步不抬长步的膝',()=>{
  const take=make()
  Object.assign(take.cues[4],{actor:'east',target:'west',action:'approach',director:undefined})
  const f=take.cues[4].frame+8
  const a=choreograph(take,f,1).poses[3].step
  const b=choreograph(take,f,1.22).poses[3].step
  assert.ok(a.distance<b.distance)
  assert.ok(a.swing[0].y<b.swing[0].y)
  assert.ok(a.swing[0].y>.03&&a.swing[0].y<.07)
})

test('三四人按每拍说话者依次转头，肩带跟随，脚下不随对话换位，倒拖一致',()=>{
  for(const count of [3,4]){
    const take=make(count)
    const start=choreograph(take,0)
    assert.ok(start.poses.every(p=>!p.kinetics))
    assert.ok(start.poses[start.a].step)
    let last
    for(let frame=0;frame<take.frames;frame++){
      const beat=choreograph(take,frame)
      for(const [j,p] of beat.poses.entries()){
        assert.notEqual(p.partner,j)
        close(p.look.weights[j],0)
        close(p.look.weights.reduce((s,x)=>s+x,0),1)
        assert.ok(p.look.distance>1)
        if(frame-beat.cue.frame===35)assert.equal(p.partner,j===beat.a?beat.b:beat.a)
        if(last){
          const q=last.poses[j]
          assert.ok(Math.abs(p.yaw+p.look.yaw-q.yaw-q.look.yaw)<.22)
          assert.ok(Math.abs(p.look.turn-q.look.turn)<.10)
          if(frame>36)assert.deepEqual([p.x,p.z,p.yaw],[q.x,q.z,q.yaw])
        }
      }
      last=beat
    }
    const reopened=JSON.parse(JSON.stringify(take))
    for(const f of [414,163,15,0,254,3])assert.deepEqual(choreograph(reopened,f),choreograph(take,f))
  }
})

test('前脚落地后保持世界位置与朝向，日常急停伸手，不触发战斗架势',()=>{
  const take=make()
  for(const spread of [.92,1,1.15]){
    const origin=choreograph(take,0,spread).poses[0]
    const end=choreograph(take,37,spread).poses[0]
    assert.ok(end.x-origin.x>.49)
    for(let f=0;f<=33;f++){
      const {poses}=choreograph(take,f,spread)
      assert.ok(poses.every(p=>!p.kinetics))
      const p=poses[0]
      for(const [j,foot] of p.step.swing.entries()){
        if(f>=Math.ceil(driveContacts[j]*take.fps))assert.equal(foot.phase,1)
        if(foot.phase!==0&&foot.phase!==1)continue
        const mark=foot.phase===1?end:origin
        close(p.x+foot.x,mark.x)
        close(p.z+foot.z,mark.z)
        close(p.yaw+foot.yaw,mark.yaw)
      }
    }
  }
  const listener=performanceAt(take,24,take.cast[1].id)
  assert.ok(listener.gesture?.weight>.5)
  assert.equal(listener.jaw,0)
})

test('旁听者有各自的接戏节奏，不复述口型或受击，命中只影响指定对象',()=>{
  const take=make()
  const quiet={...take,cues:take.cues.map(c=>({...c,text:''}))}
  for(const {id} of take.cast.slice(2)){
    const frames=Array.from({length:75},(_,f)=>performanceAt(take,f,id))
    assert.ok(frames.every(p=>!p.jaw&&!p.gesture))
    assert.ok(frames.some((p,f)=>Math.abs(p.lean-performanceAt(quiet,f,id).lean)>.02))
  }
  const c=take.cues[3]
  Object.assign(c,{action:'skill',skill:'fx',text:'',pcm:''})
  delete c.director
  const report={index:3,actor:c.actor,target:c.target,skill:'fx',releaseFrame:c.frame+15,contactFrame:c.frame+30,result:'hit'}
  const hit=bindReports(take,[report])
  const miss=bindReports(take,[{...report,contactFrame:null,result:'miss'}])
  assert.deepEqual(choreograph(hit,10).poses,choreograph(make(),10).poses)
  for(const frame of [c.frame+10,c.frame+29,c.frame+30,c.frame+47]){
    const {poses,b}=choreograph(hit,frame)
    for(const [j,p] of poses.entries())assert.equal(p.kinetics?.kind==='impact',j===b&&frame>=report.contactFrame)
    assert.ok(choreograph(miss,frame).poses.every(p=>p.kinetics?.kind!=='impact'))
  }
})

function shot(take,frame,view='auto',spread=1,aspect=16/9){
  const beat=choreograph(take,frame,spread)
  const people=beat.poses.map(({x,z},i)=>{
    const eyeHeight=i%2?1.71:1.53
    return {at:new Vector3(x,0,z),face:new Vector3(x,eyeHeight,z),person:{eyeHeight}}
  })
  const result=groupShot(take,beat,people,view,spread,aspect)
  const camera=new PerspectiveCamera(result.fov,aspect,.038,165)
  camera.position.copy(result.position)
  camera.lookAt(result.focus)
  camera.updateMatrixWorld()
  return {...result,people,camera}
}

test('两面全身镜头从开场到散场不推拉，三四人头脚留在画内',()=>{
  for(const count of [3,4]){
    const take=make(count)
    for(const aspect of [16/9,4/3])for(const spread of [.92,1.15])for(const view of ['wide','reverse']){
      const start=shot(take,0,view,spread,aspect)
      for(const f of [6,14,19,31,55,201,take.frames-1]){
        const s=shot(take,f,view,spread,aspect)
        assert.deepEqual(s.position,start.position)
        assert.deepEqual(s.focus,start.focus)
        assert.equal(s.fov,start.fov)
        assert.equal(s.indices.length,count)
        for(const p of s.people)for(const h of [0,p.person.eyeHeight+.25]){
          const v=p.at.clone().setY(h).project(s.camera)
          assert.ok(Math.abs(v.x)<.94&&Math.abs(v.y)<.94&&v.z<1)
        }
      }
    }
  }
})

test('自动先交代全场再切问答，听者接话时延续同一镜头，指定机位优先',()=>{
  const take=make()
  assert.deepEqual(shot(take,0).indices,[0,1,2,3])
  const line=take.cues[2],cut=take.cues[3].frame
  assert.deepEqual(shot(take,line.frame+18).indices,[2,0])
  const before=shot(take,cut-1),after=shot(take,cut)
  assert.deepEqual(before.indices,[0])
  assert.deepEqual(after.indices,[0])
  assert.ok(after.position.distanceTo(before.position)<.01)
  line.camera='wide'
  assert.equal(shot(take,cut-1).indices.length,4)
  line.camera='pair'
  assert.deepEqual(shot(take,cut-1).indices,[2,0])
  line.camera='close'
  assert.deepEqual(shot(take,cut-1).indices,[2])
})

test('换到另一侧说话时先留在上一个机位，转过脸后才切近',()=>{
  const take=make(),line=take.cues[3]
  line.target=take.cast[1].id
  const before=shot(take,line.frame-1),turn=shot(take,line.frame)
  assert.deepEqual(before.indices,[2,0])
  assert.deepEqual(turn.indices,before.indices)
  assert.deepEqual(turn.position,before.position)
  assert.deepEqual(shot(take,line.frame+20).indices,[0])
})

test('连续挪位后，旁听者在不挪脚的前提下仍能转向来人',()=>{
  const take=make()
  const moves=[[0,2,'approach'],[0,2,'speak'],[2,3,'retreat'],[3,2,'speak'],
    [1,2,'speak'],[2,1,'speak'],[2,3,'retreat'],[2,1,'approach']]
  take.cues=moves.map(([a,b,action],i)=>({
    frame:i*56,frames:56,action,actor:take.cast[a].id,target:take.cast[b].id,text:'',pcm:''
  }))
  take.frames=moves.length*56
  for(let f=0;f<take.frames;f++){
    const {poses}=choreograph(take,f,1.26)
    for(const p of poses){
      if(p.look.weights[p.partner]<.999)continue
      const q=poses[p.partner]
      const error=Math.atan2(q.x-p.x,q.z-p.z)-p.yaw-p.look.yaw
      assert.ok(Math.abs(Math.atan2(Math.sin(error),Math.cos(error)))<.05)
    }
  }
})

test('交换发话人与答话人后，正反打避开前景，留出朝向对方的空间',()=>{
  for(const count of [3,4])for(const spread of [.92,1.15]){
    const take=make(count),line=take.cues[2]
    for(const [a,p] of take.cast.entries())for(const [b,q] of take.cast.entries()){
      if(a===b)continue
      Object.assign(line,{actor:p.id,target:q.id,camera:'close'})
      const {indices,people,camera,position}=shot(take,line.frame+35,'auto',spread)
      assert.deepEqual(indices,[a])
      const face=people[a].face,axis=face.clone().sub(position)
      const side=Math.sign(people[b].at.x-people[a].at.x)
      const projected=face.clone().project(camera)
      assert.ok(projected.x*side<0&&Math.abs(projected.x)<.4)
      for(const [i,r] of people.entries()){
        if(i===a)continue
        const k=Math.max(0,Math.min(1,r.face.clone().sub(position).dot(axis)/axis.lengthSq()))
        assert.ok(position.clone().addScaledVector(axis,k).distanceTo(r.face)>.45)
      }
    }
  }
})
