import { useEffect, useRef, useState } from 'react'
import * as T from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { assetSchema } from '../sdk/index.js'
import { Archive, Box, Building, Camera, CodeXml, Cuboid, FileJson2, FolderOpen, ImagePlus, LampDesk, Layers3, Lightbulb, MapPlus, Move, PackageOpen, PenLine, Route, Send, Sparkles, SquareDashed, TreePine, Unplug, Waves, Waypoints } from 'lucide-react'
import { archive, clean, download, json, saveProject, type AssetDraft } from './files.js'
import { Btn, Field, FileButton, Group, Modal, Options, Photo, type Props } from './ui.js'
import { BoardForm } from './boards.js'
import './asset-import.css'
import './works.css'
import {Keep,MySets} from './sets/controls.js'

function ModelTurntable({draft}:{draft:AssetDraft}){
  const ref=useRef<HTMLCanvasElement>(null)
  useEffect(()=>{
    const canvas=ref.current!
    const gl=new T.WebGLRenderer({canvas,alpha:true,antialias:true})
    gl.setPixelRatio(Math.min(devicePixelRatio,2))
    const scene=new T.Scene()
    const box=new T.Box3().setFromObject(draft.model,true)
    const sphere=box.getBoundingSphere(new T.Sphere())
    const camera=new T.PerspectiveCamera(40,1,sphere.radius/100,sphere.radius*25)
    const key=new T.DirectionalLight(0xffecdb,2.1)
    key.position.set(3,5,4)
    const rim=new T.DirectionalLight(0xf0f5ff,1.25)
    rim.position.set(-3,2,-4)
    scene.add(draft.model,key,rim,new T.HemisphereLight(0xf4f8ff,0xffe6ce,1.6))
    const controls=new OrbitControls(camera,canvas)
    controls.enablePan=false
    controls.target.copy(sphere.center)
    controls.minDistance=sphere.radius*.4
    controls.maxDistance=sphere.radius*10
    camera.position.copy(sphere.center).addScaledVector(new T.Vector3(.42,.28,1).normalize(),sphere.radius*3.15)
    controls.update()
    const draw=()=>{
      const {clientWidth:w,clientHeight:h}=canvas
      if(!w||!h)return
      camera.aspect=w/h
      camera.updateProjectionMatrix()
      gl.setSize(w,h,false)
      gl.render(scene,camera)
    }
    const resize=new ResizeObserver(draw)
    resize.observe(canvas)
    controls.addEventListener('change',draw)
    return ()=>{resize.disconnect();controls.dispose();scene.remove(draft.model);gl.dispose();gl.forceContextLoss()}
  },[draft])
  return <canvas ref={ref} aria-label="模型旋转预览"/>
}
function AssetImport({w,draft}:Props&{draft:AssetDraft}){
  const {asset}=draft
  const [name,rename]=useState(asset.name),[height,size]=useState(String(+asset.height.toPrecision(6)))
  const [source,from]=useState(asset.source),[license,terms]=useState(''),[tags,tag]=useState('')
  const factor=Number(height)/asset.height
  const candidate=assetSchema.safeParse({...asset,name:name.trim(),height:Number(height),radius:asset.radius*factor,
    source:source.trim()||asset.source,license:license.trim()||'未注明',
    tags:[...new Set(tags.split(/[、，,\s]+/).filter(Boolean))]})
  const cancel=()=>{if(!w.busy)w.dismissAsset()}
  return <Modal title="导入三维素材" close={cancel} wide>
    <section className="assetImport">
      <div className="modelStage">
        <ModelTurntable draft={draft}/>
        <span>拖动旋转　滚轮缩放</span>
      </div>
      <div className="modelMeta">
        <label>名称<input value={name} maxLength={108} onChange={e=>rename(e.target.value)}/></label>
        <label>高度（米）<input type="number" min={.005} max={5000} step="any" value={height} onChange={e=>size(e.target.value)}/></label>
        <small>{candidate.success?'等比缩放后宽 '+(draft.width*factor).toFixed(3)+' m，深 '+(draft.depth*factor).toFixed(3)+' m':'请核对名称、标签和尺寸'}</small>
        {draft.skippedTops?<small>模型较复杂，已跳过平面测量，仍能照常摆放模型。</small>:
          !!asset.tops?.length&&<small>找到 {asset.tops.length} 处平面，选中模型后可以往上摆东西。</small>}
        <label>来源<input value={source} maxLength={256} placeholder="作者、网址或项目" onChange={e=>from(e.target.value)}/></label>
        <label>使用许可<input value={license} maxLength={256} list="licenses" placeholder="未注明，可填写原始许可" onChange={e=>terms(e.target.value)}/></label>
        <datalist id="licenses">{['本人原创','CC0-1.0','CC-BY-4.0','仅限项目内部使用'].map(text=><option key={text} value={text}/>)}</datalist>
        <label>检索标签<input value={tags} maxLength={256} placeholder="用空格或逗号分隔" onChange={e=>tag(e.target.value)}/></label>
        <small className="modelHash" title={asset.hash}>SHA-256 · {asset.hash}</small>
      </div>
    </section>
    {w.warning&&<section className="danger">{w.warning}</section>}
    <footer><Btn label="取消导入" onClick={cancel} disabled={!!w.busy}>取消</Btn>
      <Btn label="预览导入" className="primary" onClick={()=>candidate.success&&w.reviewAsset(candidate.data)}
        disabled={!candidate.success||!!w.busy}>预览导入</Btn></footer>
  </Modal>
}

function Generate({w}:Props){
  const [description,write]=useState(''),[board,set]=useState(w.doc.boards.find(b=>b.role==='asset')?.id??'')
  const ref=w.doc.boards.find(b=>b.id===board)
  return <Modal title="生成三维素材" close={()=>w.popup()}>
    <section>
      <textarea rows={4} placeholder="物品的名称、材质和尺寸" value={description} onChange={e=>write(e.target.value)}/>
      <Field name="参考图"><Options value={board} set={set} options={{'':'只使用文字',...Object.fromEntries(w.doc.boards.map(b=>[b.id,b.name]))}}/></Field>
      {ref&&<Photo blob={w.files.get(ref.hash)} className="refAsset"/>}
      {w.status?.generator?<p>提交会把这里的文字和所选图片发送至 {w.status.generator}。服务可能产生费用，获得的 GLB 将进入预览。</p>:
        <p>还没连接模型生成服务。你可以先导入自己的 GLB 文件。</p>}
    </section>
    <footer>
      <FileButton label="导入 GLB 文件" icon={FolderOpen} choose={w.uploadAsset} accept=".glb">导入 GLB</FileButton>
      <Btn label="提交生成" icon={Send} className="primary" disabled={!w.status?.generator||(!description.trim()&&!ref)}
        onClick={()=>w.generateAsset(description,board)}>提交生成</Btn>
    </footer>
    {w.warning&&<section className="danger">{w.warning}</section>}
  </Modal>
}

function Add({w}:Props){
  return <Modal title="想添加什么？" close={()=>w.popup()}>
    <section className="createGrid">
      <Btn icon={Building} label="添加建筑" onClick={()=>w.add({kind:'building'},'建筑')}>建筑</Btn>
      <Btn icon={Box} label="添加方体" onClick={()=>w.add({kind:'shape',shape:'box'},'方体')}>方体</Btn>
      <Btn icon={Cuboid} label="添加立柱" onClick={()=>w.add({kind:'shape',shape:'cylinder'},'立柱')}>立柱</Btn>
      <Btn icon={Lightbulb} label="添加点光源" onClick={()=>w.add({kind:'light'},'点光源')}>点光源</Btn>
      <Btn icon={LampDesk} label="添加聚光灯" onClick={()=>w.add({kind:'light',type:'spot'},'聚光灯')}>聚光灯</Btn>
      <Btn icon={PackageOpen} label="选择模型" onClick={()=>{w.left='library';w.popup()}}>素材库</Btn>
      <Btn icon={Route} label="创建道路" onClick={()=>w.add({kind:'path',points:[],use:'road'},'道路')}>道路</Btn>
      <Btn icon={Waves} label="创建河道" onClick={()=>w.add({kind:'path',points:[],use:'river',width:5},'河道')}>河道</Btn>
      <Btn icon={SquareDashed} label="画出立体形状" onClick={()=>w.add({kind:'shape',shape:'extrusion',area:[]},'立体形状')}>画出立体形状</Btn>
    </section>
    <section><p>建筑和道具点一下就能放。道路和河道用鼠标画出来。想做桥或台阶，选中道路后改一下用途。</p></section>
  </Modal>
}
function Help({w}:Props){
  return <Modal title="造境 · 工作台指南" close={()=>w.popup()} wide>
    <div className="manual">
      <section><h3>视口操作</h3><dl>
        <dt>右键拖动 / 中键拖动</dt><dd>旋转 / 平移</dd>
        <dt>滚轮 / F</dt><dd>远近 / 聚焦选择</dd>
        <dt>V / G</dt><dd>选择 / 平面移动</dd>
        <dt>Shift + 单击</dt><dd>追加选择</dd>
        <dt>P / L / B</dt><dd>线 / 圈 / 笔刷</dd>
        <dt>W A S D / Shift</dt><dd>漫游 / 加速</dd>
        <dt>Tab / Esc</dt><dd>净画面 / 返回</dd>
        <dt>Ctrl + Z / Y / S</dt><dd>撤销 / 重做 / 保存</dd>
      </dl></section>
      <section><h3>从文字、图片到可编辑场景</h3>
        <p>在下方描述你要的环境、路径和事件。可用加号放入多张图片，用勾选标记本次引用。平面图可以标定，视角图可用当前机位拍摄。画线后输入道路要求，圈选后可改选区内的物件。</p>
        <p>按 Ctrl + V 粘贴图片。圈选或笔刷可切换到「可见物件」，描过立面或桥面即可选中整个物件。绑定机位按当前三维场景投射，旧图中的物件可能已经移动。</p>
        <p>确认前可在原版和预览间切换。保存只包含已确认的版本。场景、引用图片和自有 GLB 一起存入 .zaojing。</p>
        <h3>模型连接</h3>
        {w.status?.ready?<p>{w.status.model} · {w.status.provider}<br/>{w.status.vision&&'视觉分析 · '+w.status.vision}
          {!w.status.local&&'提交会将场景摘要和选中的参考图片发送至该服务。'}</p>:
          <p>连接本机的 .local/model.json 或使用 ZAOJING_CHAT_URL 配置兼容服务。</p>}
        {w.latest&&<Btn label="查看上一次 AI 方案" onClick={()=>w.popup('logs')}>查看上一次 AI 方案</Btn>}
      </section>
    </div>
  </Modal>
}

function Exchange({w}:Props){
  const saveJson=()=>{download(json(w.session.world),clean(w.doc.title)+'.json');w.popup()}
  return <Modal title="导出" close={()=>w.popup()}>
    {w.assembled&&<p>想继续改拼装，请保存可编辑工程。场景数据和跨引擎场景包只保留分件，走道和门洞需要在目标引擎里复查。</p>}
    <section className="exportChoices">
      <Btn icon={Archive} label="可编辑工程" onClick={()=>{w.popup();w.save()}}><div>可编辑工程<small>.zaojing · 含图片与自有模型</small></div></Btn>
      <Btn icon={FileJson2} label="场景数据" onClick={saveJson}><div>场景数据<small>世界 JSON · 文件保留哈希引用</small></div></Btn>
      <Btn icon={PackageOpen} label="跨引擎场景包" onClick={w.exchange}><div>跨引擎场景包<small>{w.routeFile?'保留随图路线，临时试走不会覆盖它':w.navigation?.world===w.session.world?'附上这次试走的地点':'ZIP · 清单、分件 GLB 与来源记录'}</small></div></Btn>
      <Btn icon={Camera} label="视口图片" onClick={w.capture}><div>视口图片<small>PNG · 当前机位与渲染层</small></div></Btn>
    </section>
  </Modal>
}
export function Dialogs({w}:Props){
  if(w.menu==='favorites')return <MySets w={w}/>
  if(w.menu==='keep'&&w.favorites.draft)return <Keep w={w} draft={w.favorites.draft}/>
  if(w.menu==='works')return <Modal title="挑一张接着搭" close={()=>w.popup()} wide>
    <section className="workShelf">
      <p>{w.blank?'点图片先看看，确认后就能改。保存时会得到自己的副本。':'点图片先看看，放弃后就回到这里。想保留当前作品，请先保存。'}</p>
      <div>{w.status?.works?.map(({id,title,hint})=><button key={id} type="button" onClick={()=>w.tryWork(id)}>
        <img src={'/api/works/'+encodeURIComponent(id)+'.jpg'} alt=""/>
        <strong>{title}</strong><span>{hint}</span>
      </button>)}</div>
    </section>
  </Modal>
  if(w.menu==='asset'&&w.pendingAsset)return <AssetImport w={w} draft={w.pendingAsset}/>
  if(w.menu==='board')return <BoardForm w={w}/>
  if(w.menu==='generate')return <Generate w={w}/>
  if(w.menu==='add')return <Add w={w}/>
  if(w.menu==='export')return <Exchange w={w}/>
  if(w.menu==='help')return <Help w={w}/>
  if(w.menu==='logs')return <Modal title="本次规划与视觉观察" close={()=>w.popup()} wide>
    <section><pre>{JSON.stringify(w.latest,null,2)}</pre></section>
  </Modal>
  return null
}
