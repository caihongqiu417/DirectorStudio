// Independent Node consumer of the production import / render / validation API.
import {fromPackage,savePackage} from '../browser.mjs'
import {renderStage} from '../landing/runtime.mjs'
import {sha,readPack} from '../pack.mjs'
import {createHash} from 'node:crypto'
import {zipSync} from 'fflate'

export const digest=bytes=>createHash('sha256').update(bytes).digest('hex')
export const mode=source=>source.native?.active?.landing??(source.native?.active?'box':'original')
export async function strictOpen(R,bytes,library,{landing=false,retry=true,name='未命名.directorpack'}={}){
  const trace=[]
  let opened=await fromPackage(bytes,name,library,{landing})
  for(;;){
    const {source,validate}=opened
    const cache=await renderStage(source,R)
    const attempt={mode:mode(source)}
    trace.push(attempt)
    try{await validate?.(cache)}
    catch(error){
      attempt.reason=error.message
      if(!retry||trace.length>1||!opened.alternate)throw error
      opened=opened.alternate()
      continue
    }
    return {source,cache,trace}
  }
}

// Optional second check: only a known canonical export is expected to be
// byte-identical. The product itself accepts equivalent container encodings.
export async function verifyExport(opened,expected){
  const saved=await savePackage(opened.source,opened.cache)
  if(Buffer.compare(saved,expected)!==0||await sha(saved)!==digest(expected))
    throw Error('重开后导出的作品与预期不一致')
  return saved
}

// Keep test mutations in memory. A fresh internal manifest distinguishes
// a consistency failure from an ordinary failed archive checksum.
export async function changeArchive(input,change,{seal=true}={}){
  const pkg=await readPack(input)
  const parts={...pkg.parts}
  const doc=structuredClone(pkg.doc)
  change(doc,parts)
  parts['project.director']=Buffer.from(JSON.stringify(doc))
  if(seal){
    const manifest=Object.entries(parts).filter(([key])=>key!=='package.sha256')
      .map(([key,file])=>digest(file)+'  '+key+'\n').join('')
    parts['package.sha256']=Buffer.from(manifest)
  }
  return zipSync(parts,{level:2,mtime:new Date(2000,0,1)})
}
