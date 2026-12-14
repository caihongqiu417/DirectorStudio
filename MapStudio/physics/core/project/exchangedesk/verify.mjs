import {readFile,stat} from 'node:fs/promises'
import {join} from 'node:path'
import {sha} from '../pack.mjs'
import {prepare} from './data.mjs'
import assert from 'node:assert/strict'

const [home,id,expected]=process.argv.slice(2)
assert(/^editor-[a-zA-Z0-9_-]+$/.test(id))
const dir=join(home,'exchangedesk',id)
const html=await readFile(join(dir,'index.html'))
const receipt=JSON.parse(await readFile(join(dir,'review.json')))
assert.equal(await sha(html),expected)
assert.equal(receipt.html,expected)
const items=await prepare(home,receipt.selection)
const all=Buffer.from(JSON.stringify(items))
assert.equal(await sha(all),receipt.digest)
assert.deepEqual(items.map(j=>j.seal),receipt.seals)
const source=html.toString()
const encoded=source.split('type="application/octet-stream">')[1].split('</script>')[0]
assert.equal(encoded,all.toString('base64'))
assert(source.includes(receipt.digest))
const links=[...source.split('<script')[0].matchAll(/<a href="([^"]+)"/g)]
for(const [,relative] of links)assert(relative.startsWith('../')&&(await stat(join(dir,relative))).isFile())
assert.equal(links.length,8)
console.log(receipt.selection,items.length,'件，实采、帧间、素材摘要和本地入口均匹配',expected)
