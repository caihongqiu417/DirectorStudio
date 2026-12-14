// Compare the same animation with and without contact between just this actor
// and this crate. The authored scene and the terrain remain intact in both runs.
import {readFile} from 'node:fs/promises'
import {createRequire} from 'node:module'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'
import {createTake} from '../../../index.mjs'
import {build} from '../../../rigid/world.mjs'

const R=createRequire(import.meta.url)('@dimforge/rapier3d-compat')
const bytes=await readFile(process.argv[2]),take=JSON.parse(bytes)
const {actor,crate}=take.metadata.port.extras
const xyz=v=>[v.x,v.y,v.z]
function trial(ignore){
  const steps=[]
  function factory(config){
    const specs=[...config.bodies,...config.proxies],handles=new Map(),byHandle=new Map()
    const joints=new Map(config.proxies.filter(p=>p.actor===actor).map(p=>[p.id,p.joint]))
    class Capture extends R.World{
      createRigidBody(...args){
        const rb=super.createRigidBody(...args)
        const id=specs[handles.size].id
        handles.set(id,rb.handle)
        byHandle.set(rb.handle,id)
        return rb
      }
      createCollider(desc,parent){
        const c=super.createCollider(desc,parent)
        const id=byHandle.get(parent.handle)
        // The unmodified rig uses the full mask for every collider.
        assert.equal(c.collisionGroups()>>>0,0xffffffff)
        if(ignore&&id===crate)c.setCollisionGroups(0x00010001)
        if(ignore&&joints.has(id))c.setCollisionGroups(0x00020002)
        return c
      }
      step(...args){
        super.step(...args)
        const rb=id=>this.getRigidBody(handles.get(id))
        const box=rb(crate).collider(0),forces={},proxies={}
        for(const [id,joint] of joints)proxies[joint]=xyz(rb(id).translation())
        this.contactPairsWith(box,other=>{
          const joint=joints.get(byHandle.get(other.parent().handle))
          if(!joint)return
          this.contactPair(box,other,(m,flipped)=>{
            const normal=xyz(m.normal()).map(v=>flipped?v:-v)
            for(let k=0;k<m.numContacts();k++){
              const j=m.contactImpulse(k)
              if(!(j>1e-7))continue
              assert(!ignore)
              const f=forces[joint]??={sum:0,vector:[0,0,0]}
              f.sum+=j
              for(let i=0;i<3;i++)f.vector[i]+=j*normal[i]
            }
          })
        })
        steps.push({box:xyz(box.translation()),forces,proxies})
      }
    }
    return build({...R,World:Capture},config)
  }
  const player=createTake(structuredClone(take),{rigid:factory})
  try{
    for(let tick=0;tick<player.length;tick++)player.at(tick)
  }finally{player.dispose()}
  return steps
}
const contact=trial(false),free=trial(true)
assert.equal(contact.length,free.length)
process.stdout.write(JSON.stringify({
  source:createHash('sha256').update(bytes).digest('hex'),contact,free
}))
