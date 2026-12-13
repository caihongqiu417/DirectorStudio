import assert from 'node:assert/strict'
import {readFileSync, writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {unzipSync, strFromU8} from 'fflate'
import {Session,walk,walker,type XYZ} from '../../sdk/index.js'
import {compileLandform as compile,constraintsSchema,verifyPassage} from '../../sdk/landform/index.js'
import {auditMesh} from './mesh.js'

const dir=join(process.env.LANDFORM_DIR!,process.argv[2])
for(const key of ['reopened','port','port-restored']){
  const file=readFileSync(join(dir,key+'.zaojing'))
  const site=compile(new Session(JSON.parse(strFromU8(unzipSync(file)['world.json']))).world)
  const id=site.world.nodes.at(-1)!.id
  const r=verifyPassage(site,id,constraintsSchema.parse({}))
  for(const reverse of [false,true]){
    const path=reverse?r.points.slice().reverse():r.points
    const feet:XYZ[]=[path[0]]
    for(let i=1;i<path.length;i++){
      feet.push(walk(site,feet.at(-1)!,path[i][0]-path[i-1][0],path[i][2]-path[i-1][2]))
    }
    const proof=await auditMesh(site,feet,id,{source:'structure'})
    const summary={key,reverse,id,lengthM:r.lengthM,grade:r.maxGrade,dy:feet.at(-1)![1]-feet[0][1],
      maxFloat:proof.maxFloatM,maxSink:proof.maxSinkM,count:feet.length}
    console.log(summary)
    writeFileSync(join(dir,key+(reverse?'-reverse':'')+'-mesh.json'),JSON.stringify({summary,walker,feet,proof},null,2))
    assert.equal(proof.floating.length+proof.sunken.length+proof.blocked.length+proof.missingDeck.length,0)
  }
}
