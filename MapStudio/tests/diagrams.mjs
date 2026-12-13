import { start,reports } from './driver.mjs'
import { join } from 'node:path'
import { mkdir,writeFile } from 'node:fs/promises'

/** Synthetic, labelled ground truth for spatial experiments. Reusing the
 * same prompt under reflection tests whether the image actually matters. */
const out=join(reports,'diagrams')
await mkdir(out,{recursive:true})
const {page,browser}=await start(840,840)
const groundTruth=[]
try{
  for(const [i,mirror] of [[0,false],[1,true],[2,false],[3,true]]){
    function xy(x,z){return i<2?[mirror?100-x:x,z]:[z,mirror?100-x:x]}
    const scene={house:xy(23,32),tree:xy(76,71),road:[xy(56,7),xy(45,93)]}
    const url=await page.evaluate(({house,tree,road})=>{
      const canvas=document.createElement('canvas')
      canvas.width=canvas.height=800
      const c=canvas.getContext('2d');c.scale(8,8)
      c.fillStyle='#f9f5e8';c.fillRect(0,0,100,100)
      c.lineWidth=.1;c.strokeStyle='#c7c3b8'
      for(let i=0;i<=100;i+=10){
        c.beginPath();c.moveTo(i,0);c.lineTo(i,100);c.moveTo(0,i);c.lineTo(100,i);c.stroke()
      }
      c.fillStyle='#dd7426';c.fillRect(house[0]-8,house[1]-6,16,12)
      c.strokeStyle='#ae5722';c.lineWidth=.4;c.strokeRect(house[0]-8,house[1]-6,16,12)
      c.strokeStyle='#747683';c.lineWidth=5
      c.beginPath();c.moveTo(...road[0]);c.lineTo(...road[1]);c.stroke()
      c.fillStyle='#398655';c.beginPath();c.arc(...tree,5,0,2*Math.PI);c.fill()
      return canvas.toDataURL('image/png').split(',')[1]
    },scene)
    await writeFile(join(out,i+'.png'),Buffer.from(url,'base64'))
    groundTruth.push(scene)
  }
  await writeFile(join(out,'targets.json'),JSON.stringify(groundTruth,null,2))
}finally{await browser.close()}
