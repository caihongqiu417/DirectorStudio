// Build-time only. Install the optional glTF Transform utilities in the scratch
// folder, then run node motion/pack_ranger.mjs <scratch>. See public/actors/.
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
const paths={
  'body.glb':'public/models/characters/man.glb',
  'ranger.glb':'public/models/wear/man/ranger.glb',
}
const takes=['Idle_Loop','Walk_Loop','Jog_Fwd_Loop','Hit_Chest','Spell_Simple_Shoot','Leap','Sword_Sweep','Throw']
for(const name of takes) paths[name+'.glb']='public/models/animations/universal/'+name+'.glb'
const notices=['Universal-Base-Characters','Modular-Character-Outfits-Fantasy','Universal-Animation-Library','Universal-Animation-Library-2']
for(const name of notices) paths[name+'.txt']='licenses/Quaternius-'+name+'.txt'

const hashes={}
for(const [file,url] of Object.entries(paths)){
  const path=resolve(folder,file)
  if(!process.argv.includes('--offline')){
    const response=await fetch(upstream+url)
    if(!response.ok)throw Error(response.status+' '+url)
    await writeFile(path,new Uint8Array(await response.arrayBuffer()))
  }
  hashes[url]=createHash('sha256').update(await readFile(path)).digest('hex')
}
await writeFile(resolve(out,'ranger-sources.json'),JSON.stringify({upstream,sha256:hashes},null,2)+'\n')
await writeFile(resolve(out,'Quaternius.txt'),(await Promise.all(notices.map(n=>readFile(resolve(folder,n+'.txt'),'utf8')))).join('\n\n'))

await MeshoptDecoder.ready
const io=new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({'meshopt.decoder':MeshoptDecoder})
const read=name=>io.read(resolve(folder,name+'.glb'))
const target=await read('ranger')
const root=target.getRoot()
root.getAsset().copyright='Quaternius — Universal Base Characters, Modular Character Outfits Fantasy, Universal Animation Library 1 & 2 (CC0)'
const byName=new Map(root.listNodes().map(n=>[n.getName(),n]))
const skin=root.listSkins()[0]
const group=byName.get('Armature')
for(const n of root.listNodes()) if(n.getMesh()&&!n.getName().startsWith('Ranger_')) n.dispose()
const head=await read('body')
const headMeshes=head.getRoot().listMeshes()
const copies=copyToDocument(target,head,headMeshes)
for(const mesh of headMeshes) {
  group.addChild(target.createNode('Face_'+mesh.getName()).setMesh(copies.get(mesh)).setSkin(skin))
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
await io.write(resolve(out,'ranger.glb'),target)
