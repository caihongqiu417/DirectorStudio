// 只由打包自测入口在隔离的 WebView2 配置中执行，避免读取或覆盖玩家工程。
void (async()=>{
  const until=async(fn,label)=>{
    for(let i=0;i<120;i++){
      const result=fn()
      if(result)return result
      await new Promise(r=>setTimeout(r,100))
    }
    throw Error('超时 '+label)
  }
  const click=async label=>{
    const button=await until(()=>[...document.querySelectorAll('button')].find(b=>b.textContent.trim()===label&&!b.disabled),label)
    button.click()
  }
  const ready=await until(()=>window.review?.state().ready,'加载角色')
  if(!ready||window.review.state().data.project.skills.length!==0)throw Error('预期空白工程')
  await click('手工新建')
  await click('采用')
  await until(()=>window.review.state().data.skill,'创建技能')
  const {frame,image}=window.review.sample(41)
  if(!frame.shots.length||image.length<5000)throw Error('未绘制飞行帧')
  await click('保存')
  const status=await (await fetch('/api/status')).json()
  const bvh=await new Promise((resolve,reject)=>{
    const worker=new Worker('./models/sprongmotion.js',{type:'module'})
    worker.onmessage=({data})=>{
      worker.terminate()
      if(data.error)reject(Error(data.error))
      else resolve(data.bvh)
    }
    worker.onerror=()=>reject(Error('无法启动动作线程'))
    worker.postMessage({id:1,input:{prompt:'A person raises both arms and jumps.',duration:1.5,seed:82}})
  })
  const frames=Number(bvh.match(/Frames:\s*(\d+)/)?.[1])
  if(!bvh.includes('HIERARCHY')||!frames)throw Error('动作生成没有返回有效的 BVH')
  window.skillTest={ok:status.app==='skillstudio',port:location.port,actors:window.review.state().data.project.actors.length,
    shots:frame.shots.length,imageBytes:image.length,motionFrames:frames,userAgent:navigator.userAgent}
})().catch(e=>{window.skillTest={ok:false,error:String(e)}})
