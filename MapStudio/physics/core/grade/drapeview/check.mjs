// No browser or service. Supply only a trusted page built by navigation.py.
import {readFileSync} from 'node:fs'
import {join} from 'node:path'
import {runInNewContext} from 'node:vm'
import {strict as assert} from 'node:assert'
import {createHash} from 'node:crypto'
const path=process.argv[2]
const read=file=>readFileSync(join(path,file))
const sha=file=>createHash('sha256').update(read(file)).digest('hex')
const html=read('index.html').toString()
const data=JSON.parse(read('navigation.json'))
const script=html.match(/<script>([\s\S]+?)<\/script>/)[1]
assert.deepEqual(JSON.parse(script.match(/const record=(.*);/)[1]),data)
assert.equal(data.schema,'cine/drape-view@1')
assert.equal(data.clips.length,2)
for(const [i,clip]of data.clips.entries()){
  assert.equal(clip.index,i)
  assert.equal(clip.events.sha,sha(clip.events.file))
  for(const [view,item]of Object.entries(clip.views)){
    assert.equal(item.file,i+'-'+view+'.mp4')
    assert.equal(item.sha,sha(item.file))
    assert.equal(item.camera,sha(i+'-'+view+'.camera.json'))
  }
}
function element(){
  return {children:[],value:'1',setAttribute(){},appendChild(child){this.children.push(child)},
    replaceChildren(){this.children=[]},pause(){this.onpause?.()},load(){this.readyState=1;this.onloadedmetadata()}}
}
const nodes=Object.fromEntries(Array.from(html.matchAll(/ id="([^"]+)"/g),m=>[m[1],element()]))
const document={getElementById:id=>nodes[id],createElement:element,addEventListener(){}}
runInNewContext(script,{document},{timeout:1000})
assert.equal(nodes.movie.src,'0-front.mp4')
nodes.slider.oninput({target:{value:'34'}})
nodes.views.children[1].onclick()
assert.equal(nodes.movie.src,'0-close.mp4')
assert.equal(Math.floor(nodes.movie.currentTime*24),34)
nodes.next.onclick()
assert.equal(Math.floor(nodes.movie.currentTime*24),35)
nodes.clips.children[1].onclick()
nodes.views.children[2].onclick()
assert.equal(nodes.movie.src,'1-back.mp4')
assert.equal(Math.floor(nodes.movie.currentTime*24),35)
nodes.warnings.children.find(b=>b.textContent.includes('未决')).onclick()
assert.equal(Math.floor(nodes.movie.currentTime*24),33)
nodes.events.children[2].children[1].children.find(b=>b.textContent.includes('回落')).onclick()
assert.equal(Math.floor(nodes.movie.currentTime*24),98)
console.log('影片与相机摘要、同帧切换、逐帧、未决和回落跳转通过')
