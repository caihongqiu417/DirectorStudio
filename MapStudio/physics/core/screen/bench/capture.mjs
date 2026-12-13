import {mkdir,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import assert from 'node:assert/strict'

export async function capture(page,input,dir){
  await mkdir(join(dir,'frames'),{recursive:true})
  const at=id=>page.locator('#'+id)
  const wait=async id=>{
    await page.waitForFunction(id=>document.querySelector('#status.bad')||!document.getElementById(id).matches(':disabled'),id)
    if(await page.locator('#status.bad').count())throw Error(await at('status').innerText())
  }
  await page.goto(pathToFileURL(input).href)
  await wait('preview')
  const option=await at('library').locator('option').filter({hasText:'落座'}).getAttribute('value')
  assert(option)
  await at('library').selectOption(option)
  await wait('preview')
  await page.locator('[data-view="0"]').click()
  assert.equal(await at('scrub').getAttribute('max'),'523')
  assert.match(await at('subtitle').innerText(),/30 帧\/秒/)
  const source={input,title:await at('library').locator('option:checked').innerText(),frames:524,fps:30,
    initial:await at('summary').innerText(),view:'正面',displacementCm:[100,0,0],states:[]}
  assert.match(source.initial,/落座 240 帧/)
  await page.evaluate(()=>{
    const get=id=>document.getElementById(id)
    window.captureBench=async function(tick,phase){
      const scrub=get('scrub')
      scrub.value=tick
      scrub.dispatchEvent(new Event('input'))
      const a=get('a'),b=get('b'),w=a.width,h=a.height
      const clock=get('clock').textContent
      if(!clock.startsWith('F '+tick+' / 523'))throw Error('时间线没有停在目标帧 '+clock)
      const orig=get('stateA').textContent,edit=get('stateB').textContent
      const image=a.getContext('2d').getImageData(0,0,w,h)
      const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',image.data)),
        n=>n.toString(16).padStart(2,'0')).join('')
      if(phase==='sample')return hash
      if(phase==='alone'){
        // Cache only the lossless middle panel, without keeping a second editor open.
        const png=await new Promise(resolve=>b.toBlob(resolve,'image/png'))
        if(!png)throw Error('无法缓存中栏 F'+tick)
        window.benchFrames[tick]={hash,orig,edit,png}
        return
      }
      const prior=window.benchFrames[tick]
      if(prior.hash!==hash||orig!==prior.orig)throw Error('原版帧的画幅或内容发生变化 F'+tick)
      const middle=await createImageBitmap(prior.png)
      const canvas=document.createElement('canvas')
      canvas.width=w*3;canvas.height=h+106
      const ctx=canvas.getContext('2d',{alpha:false})
      ctx.fillStyle='#101922';ctx.fillRect(0,0,canvas.width,canvas.height)
      ctx.textBaseline='middle'
      const text=(s,x,y,font,color)=>{ctx.font=font;ctx.fillStyle=color;ctx.fillText(s,x,y)}
      const font='17px Microsoft YaHei',bright='#f1f4f8'
      const labels=['原版','只移动演员','演员与座具一起移动']
      const colors=['#b6cce7','#ffbb84','#85e1cc']
      const states=[orig,prior.edit,edit]
      for(const [i,item] of [a,middle,b].entries()){
        const left=i*w
        ctx.drawImage(item,left,46)
        text(labels[i],left+16,24,'bold 19px Microsoft YaHei',colors[i])
        const distance=i?'沿 X 轴移动 100 厘米':'正面固定机位'
        text(distance,left+232,24,'15px Microsoft YaHei','#a8bacd')
        const state=states[i]
        text(state,left+16,h+76,font,state.includes('坐空')?'#ff9985':state.includes('落座')?'#92e7d2':bright)
      }
      text('F '+String(tick).padStart(3,'0')+'   30 fps',w*3-149,24,'16px Consolas',bright)
      ctx.fillStyle='#475d70'
      for(const i of [1,2])ctx.fillRect(i*w-1,0,2,h+106)
      middle.close()
      window.benchFrames[tick]=null
      return {tick,states,hash,png:canvas.toDataURL('image/png').split(',')[1]}
    }
    window.benchFrames=[]
  })
  const sample=async phase=>{
    await at('choice').selectOption({label:phase==='alone'?'走位 · 演员':'带座具走位 · 演员'})
    await at('v0').fill('100')
    assert.equal(await at('v1').inputValue(),'0')
    assert.equal(await at('v2').inputValue(),'0')
    await at('preview').click()
    await wait('approve')
    assert(await at('save').isDisabled())
    assert.equal(await at('revision').innerText(),'V0')
    const summary=await at('summary').innerText()
    if(phase==='alone'){
      assert.match(summary,/坐空 240 帧/);assert.match(summary,/落座 0 帧/)
    }else{
      assert.match(summary,/落座 240 帧/);assert(!summary.includes('坐空'))
    }
    const hash=await page.evaluate(()=>window.captureBench(110,'sample'))
    source[phase]={summary,hash,status:await at('status').innerText()}
    await page.screenshot({path:join(dir,phase+'.png')})
    console.log(phase,summary,hash)
    if(phase==='linked')assert.equal(source.alone.hash,hash,'两次原版画布取景不同')
    for(let tick=0;tick<source.frames;tick++){
      const data=await page.evaluate(([t,p])=>window.captureBench(t,p),[tick,phase])
      if(data){
        const {png,...row}=data
        source.states.push(row)
        await writeFile(join(dir,'frames',String(tick).padStart(4,'0')+'.png'),Buffer.from(png,'base64'))
      }
      if((tick+1)%128===0)console.log(phase,tick+1)
    }
    await at('discard').click()
    await wait('preview')
    assert.equal(await at('revision').innerText(),'V0')
  }
  await sample('alone')
  await sample('linked')
  source.equalOriginalCanvas=source.states.length
  source.counts=['落座','坐空','落座'].map((label,i)=>source.states.filter(f=>f.states[i].includes(label)).length)
  assert.deepEqual(source.counts,[240,240,240])
  assert(source.states.every(({states:s})=>s[0].includes('落座')===s[1].includes('坐空')&&s[0].includes('落座')===s[2].includes('落座')))
  source.firstUnsupported=source.states.find(f=>f.states[1].includes('坐空')).tick
  await writeFile(join(dir,'source.json'),JSON.stringify(source,null,2))
  return source
}
