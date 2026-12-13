// node motion/pack_heroes.mjs <目录>。使用和 pack_ranger.mjs 相同的构建依赖与原始资产。
// 仅从授权的本地缓存读入，将角色与动画一起封入 glTF。源路径和哈希随角色发布。
import {createRequire} from 'node:module'
import {resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {readFile, writeFile} from 'node:fs/promises'
import {createHash} from 'node:crypto'
import {Quaternion} from 'three'

const folder=resolve(process.argv[2])
const out=fileURLToPath(new URL('../public/actors/',import.meta.url))
const packages=createRequire(resolve(folder,'package.json'))
const {NodeIO}=packages('@gltf-transform/core')
const {ALL_EXTENSIONS}=packages('@gltf-transform/extensions')
const {copyToDocument,prune,unpartition,dedup}=packages('@gltf-transform/functions')
const {MeshoptDecoder}=packages('meshoptimizer')
const release='3b798dd4e01ceb52b740c22d04159b9099a36f50'
const upstream='https://raw.githubusercontent.com/marginsystems/the-lost-storm/'+release+'/'

const styles=[
  {id:'astral',body:'characters-woman',cloth:'w-ranger',hair:'wear-woman-hair',hairMesh:'Hair_Woman_Long',
    dye:[.69,.96,1,1],hairColor:[.27,.31,.57,1]},
  {id:'ember',body:'body',cloth:'ranger',hair:'wear-man-hair',hairMesh:'Hair_Knot',
    dye:[1,.68,.47,1],hairColor:[.31,.108,.078,1]}
]
const paths={
  'body.glb':'public/models/characters/man.glb',
  'characters-woman.glb':'public/models/characters/woman.glb',
  'ranger.glb':'public/models/wear/man/ranger.glb',
  'w-ranger.glb':'public/models/wear/woman/ranger.glb',
  'wear-man-hair.glb':'public/models/wear/man/hair.glb',
  'wear-woman-hair.glb':'public/models/wear/woman/hair.glb',
}
const takes=['Idle_Loop','Walk_Loop','Jog_Fwd_Loop','Hit_Chest','Spell_Simple_Shoot','Leap','Sword_Sweep','Throw']
for(const name of takes) paths[name+'.glb']='public/models/animations/universal/'+name+'.glb'
const notices=['Universal-Base-Characters','Modular-Character-Outfits-Fantasy','Universal-Animation-Library','Universal-Animation-Library-2']
for(const name of notices) paths[name+'.txt']='licenses/Quaternius-'+name+'.txt'


const hashes={},outputs={}
for(const [file,url] of Object.entries(paths)){
  hashes[url]=createHash('sha256').update(await readFile(resolve(folder,file))).digest('hex')
}
await MeshoptDecoder.ready
const io=new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({'meshopt.decoder':MeshoptDecoder})
const read=name=>io.read(resolve(folder,name+'.glb'))

const outfits=['Pauldron','Arms','Bracers','Body','Belt_1','Belt_2','Feet','Legs'].map(name=>'Ranger_'+name)
for(const style of styles){
  const target=await read(style.cloth)
  const root=target.getRoot()
  root.getAsset().copyright='Quaternius — Universal Base Characters, Modular Character Outfits Fantasy, Universal Animation Library 1 & 2 (CC0)'
  const byName=new Map(root.listNodes().map(n=>[n.getName(),n]))
  const skin=root.listSkins()[0]
  const group=byName.get('Armature')
  for(const name of outfits)if(!byName.get(name)?.getMesh())throw Error('缺失衣装 '+name)
  for(const n of root.listNodes())if(n.getMesh()&&!outfits.includes(n.getName()))n.dispose()
  const material=root.listMaterials().find(m=>m.getName()==='MI_Ranger')
  material.setBaseColorFactor(style.dye)
  const joints=skin.listJoints().map(n=>n.getName())
  const matrices=skin.getInverseBindMatrices().getArray()
  for(const [part,names] of [[style.body,['Head','Eyebrows','Eyes']],[style.hair,[style.hairMesh]]]){
    const donor=await read(part)
    const nodes=donor.getRoot()
    const supplied=nodes.listSkins()[0]
    const bind=supplied.listJoints()
    if(bind.length!==joints.length||bind.some((j,i)=>j.getName()!==joints[i]))throw Error('关节编号不同 '+part)
    const inverse=supplied.getInverseBindMatrices().getArray()
    if(inverse.length!==matrices.length||inverse.some((x,i)=>Math.abs(x-matrices[i])>1e-6))
      throw Error('骨架初始姿态不同 '+part)
    const meshes=nodes.listMeshes().filter(m=>names.includes(m.getName()))
    if(meshes.length!==names.length)throw Error('缺失面部或发型 '+part)
    const copies=copyToDocument(target,donor,meshes)
    for(const mesh of meshes){
      const shape=copies.get(mesh)
      if(part===style.hair)for(const face of shape.listPrimitives())face.getMaterial().setBaseColorFactor(style.hairColor)
      group.addChild(target.createNode('Face_'+mesh.getName()).setMesh(shape).setSkin(skin))
    }
  }

  // Correct the different joint rest orientations in the donor animation and
  // the shorter Ranger rig in parent space. Keep every original finger channel.
  for(const take of takes) {
    const donor=await read(take)
    const clip=donor.getRoot().listAnimations()[0]
    const action=target.createAnimation(take)
    const basis=new Map()
    for(const n of donor.getRoot().listNodes()){
      const peer=byName.get(n.getName())
      if(peer) basis.set(n,new Quaternion().fromArray(n.getWorldRotation()).invert()
        .multiply(new Quaternion().fromArray(peer.getWorldRotation())))
    }
    for(const channel of clip.listChannels()) {
      const n=channel.getTargetNode()
      const peer=byName.get(n.getName())
      if(!peer) throw Error('Missing joint '+n.getName())
      const source=channel.getSampler()
      const sampler=copyToDocument(target,donor,[source]).get(source)
      const accessor=sampler.getOutput()
      const array=new Float32Array(accessor.getCount()*accessor.getElementSize())
      const src=source.getOutput()
      const values=[]
      for(let i=0;i<src.getCount();i++){
        src.getElement(i,values)
        if(channel.getTargetPath()==='rotation') {
          const parent=basis.get(n.getParentNode())
          const q=new Quaternion().fromArray(values).multiply(basis.get(n))
          if(parent)q.premultiply(parent.clone().invert())
          q.normalize().toArray(array,i*4)
        }else if(channel.getTargetPath()==='translation'&&n.getName()==='pelvis'){
          const a=n.getTranslation(),b=peer.getTranslation()
          for(let j=0;j<3;j++)array[3*i+j]=b[j]+(values[j]-a[j])*b[2]/a[2]
        }else throw Error('Unexpected animation channel')
      }
      accessor.setNormalized(false).setArray(array)
      action.addSampler(sampler).addChannel(target.createAnimationChannel().setSampler(sampler)
        .setTargetNode(peer).setTargetPath(channel.getTargetPath()))
    }
  }
  for(const extension of root.listExtensionsUsed())if(extension.extensionName==='EXT_meshopt_compression')extension.dispose()
  await target.transform(unpartition(),prune(),dedup())
  if(root.listAnimations().length!==takes.length||root.listMeshes().length!==outfits.length+4)
    throw Error('角色组件或动画不全 '+style.id)
  const used=new Set()
  for(const mesh of root.listMeshes())for(const primitive of mesh.listPrimitives()){
    const bones=primitive.getAttribute('JOINTS_0'),weights=primitive.getAttribute('WEIGHTS_0')
    if(!bones||!weights)throw Error('缺少蒙皮 '+mesh.getName())
    const indices=[],values=[]
    for(let i=0;i<bones.getCount();i++){
      bones.getElement(i,indices)
      weights.getElement(i,values)
      let total=0
      for(let j=0;j<values.length;j++)if(values[j]>0){
        if(!joints[indices[j]])throw Error('蒙皮指向不存在的关节 '+mesh.getName())
        total+=values[j]
        used.add(joints[indices[j]])
      }
      if(Math.abs(total-1)>.02)throw Error('顶点缺少有效权重 '+mesh.getName())
    }
  }
  for(const name of ['Head','hand_l','hand_r','foot_l','foot_r','middle_01_l','middle_01_r'])
    if(!used.has(name))throw Error('没有蒙皮顶点 '+name)
  const file=resolve(out,style.id+'.glb')
  await io.write(file,target)
  outputs[style.id+'.glb']=createHash('sha256').update(await readFile(file)).digest('hex')
  console.log(style.id,root.listMeshes().length,'meshes',root.listAnimations().length,'clips')
}
await writeFile(resolve(out,'heroes-sources.json'),JSON.stringify({upstream,paths,styles,outfits,takes,outputs,
  notices:notices.map(name=>paths[name+'.txt']),license:'CC0-1.0',sha256:hashes},null,2)+'\n')
