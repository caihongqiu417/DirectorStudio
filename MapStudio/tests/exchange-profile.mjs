/** Reuse the exact SDK samples in all three hosts. No chord interpolation
 * through steps or hills. A profile is a test input, never part of the map. */
import {readFile,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import assert from 'node:assert/strict'
import {readWorld,readExchange,compile,buildNavigation} from '../dist/sdk/index.js'
const [dir,report,output]=process.argv.slice(2)
const load=async path=>JSON.parse(await readFile(path,'utf8'))
const manifest=readExchange(await load(join(dir,'manifest.json')))
const site=compile(readWorld(await load(join(dir,'world.json'))))
const probe=await load(report)
assert.deepEqual(probe.data,await load(join(dir,'navigation.json')))
const graph=buildNavigation(site,probe.data,probe.rules)
const start=manifest.markers.find(m=>m.translation.every((c,k)=>Math.abs(c-probe.from[k])<1e-6))
const end=manifest.markers.find(m=>m.translation.every((c,k)=>Math.abs(c-probe.to[k])<1e-6))
assert(start&&end)
const points=probe.forward.points
assert(points.length>1)
const result=graph.route(start.id,end.id)
assert.deepEqual(JSON.parse(JSON.stringify(result.points)),points)
const profile={worldId:manifest.id,start:start.id,end:end.id,step:probe.rules.step,radius:probe.rules.radius,
  height:probe.rules.height,points:points.map(([x,y,z])=>({x,y,z}))}
await writeFile(output,JSON.stringify(profile,null,2),{flag:'wx'})
console.log('ZAOJING_PROFILE',points.length,result.length,result.minWidth,result.minHeadroom)
