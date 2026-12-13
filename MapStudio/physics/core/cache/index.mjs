// Local Node frame cache. The host supplies a trusted directory, backend and
// build identity. No path or module name is obtained from the source or cache.
import {createHash,randomUUID} from 'node:crypto'
import {serialize,deserialize} from 'node:v8'
import {openSync,closeSync,fstatSync,lstatSync,fsyncSync,writeSync,readSync,
  linkSync,unlinkSync,constants} from 'node:fs'
import {isAbsolute,join} from 'node:path'

const hash=b=>createHash('sha256').update(b).digest()
const check=(ok,why)=>{if(!ok)throw Error(why)}
const hex=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s)
const magic=Buffer.from('CINEFC01')
const prefix=magic.length+32
const stride=4+32 // uint32 byte count and SHA-256, one entry per frame

function describe({directory,backendVersion,sourceFingerprint,source}){
  check(isAbsolute(directory)&&lstatSync(directory).isDirectory(),'Expected trusted local cache directory')
  check(typeof backendVersion==='string'&&backendVersion.trim()&&hex(sourceFingerprint),'Invalid backend identity')
  check(source?.format==='cine/take@1'&&Array.isArray(source.frames)&&source.frames.length&&
    Number.isFinite(source.fps)&&source.fps>0,'Invalid cine/take@1')
  // Hash the complete JSON work file, including editor metadata. Preserve
  // property order and signed zero. Unsupported values must not disappear.
  const negativeZeros=[]
  let index=0
  const text=JSON.stringify(source,(_,value)=>{
    index++
    const type=typeof value
    if(type==='number'){
      check(Number.isFinite(value),'Invalid source number')
      if(Object.is(value,-0))negativeZeros.push(index)
    }else if(value!==null&&type!=='string'&&type!=='boolean'){
      check(type==='object'&&(Array.isArray(value)||Object.getPrototypeOf(value)===Object.prototype),
        'Expected JSON source')
    }
    return value
  })
  const stamp=JSON.stringify([process.versions.v8,backendVersion,sourceFingerprint,negativeZeros])
  const key=createHash('sha256').update(magic).update(stamp).update('\n').update(text).digest()
  const path=join(directory,key.toString('hex')+'.cineframes')
  return {directory,key,path,length:source.frames.length,fps:source.fps}
}

// The seal authenticates the entire length table and every frame digest.
// Store it outside the cache in trusted host state.
export function writeCache(options,createTake){
  const source=structuredClone(options.source)
  const {directory,key,path,length,fps}=describe({...options,source})
  const index=Buffer.alloc(prefix+stride*length)
  magic.copy(index)
  key.copy(index,magic.length)
  const temp=join(directory,'.'+randomUUID()+'.partial')
  const fd=openSync(temp,'wx',0o600)
  let shot
  try{
    try{
      shot=createTake(source)
      check(shot.length===length&&shot.fps===fps,'Timeline disagrees with source')
      let position=index.length
      for(let i=0;i<length;i++){
        const frame=shot.at(i)
        check(frame.tick===i,'Frame tick mismatch')
        const bytes=serialize(frame)
        const entry=prefix+stride*i
        index.writeUInt32LE(bytes.length,entry)
        hash(bytes).copy(index,entry+4)
        transfer(writeSync,fd,bytes,position)
        position+=bytes.length
      }
      transfer(writeSync,fd,index,0)
      fsyncSync(fd)
    }finally{
      try{shot?.dispose()}finally{closeSync(fd)}
    }
    // Atomic create-if-absent on the same filesystem. Never replace a file.
    linkSync(temp,path)
    return hash(index).toString('hex')
  }finally{unlinkSync(temp)}
}

function transfer(io,fd,b,position){
  let done=0
  while(done<b.length){
    const count=io(fd,b,done,b.length-done,position+done)
    check(count>0,'Incomplete cache')
    done+=count
  }
}

export function openCache(options,seal){
  check(hex(seal),'Expected trusted cache seal')
  const {key,path,length,fps}=describe(options)
  const file=lstatSync(path)
  check(file.isFile(),'Expected regular cache file')
  const fd=openSync(path,constants.O_RDONLY|(constants.O_NOFOLLOW??0))
  let closed=false
  function dispose(){if(!closed){closed=true;closeSync(fd)}}
  try{
    const stat=fstatSync(fd)
    check(stat.isFile()&&stat.ino===file.ino&&stat.dev===file.dev,'Cache changed while opening')
    const index=Buffer.alloc(prefix+stride*length)
    transfer(readSync,fd,index,0)
    check(hash(index).toString('hex')===seal&&index.subarray(0,magic.length).equals(magic)&&
      index.subarray(magic.length,prefix).equals(key),'Cache identity or index mismatch')
    const positions=[index.length]
    for(let i=0;i<length;i++)positions.push(positions[i]+index.readUInt32LE(prefix+stride*i))
    check(stat.size===positions[length],'Unexpected cache length')
    function read(i){
      const b=Buffer.allocUnsafe(positions[i+1]-positions[i])
      transfer(readSync,fd,b,positions[i])
      const start=prefix+stride*i+4
      check(hash(b).equals(index.subarray(start,start+32)),'Damaged frame '+i)
      return b
    }
    // Validate the whole file before allowing any deserialization.
    for(let i=0;i<length;i++)read(i)
    return Object.freeze({fps,length,dispose,at(i){
      check(!closed,'Closed cache')
      check(Number.isSafeInteger(i)&&i>=0&&i<length,'Frame outside take')
      try{
        check(fstatSync(fd).size===stat.size,'Cache length changed')
        const frame=deserialize(read(i))
        check(frame.tick===i,'Wrong cached tick')
        return frame
      }catch(error){dispose();throw error}
    }})
  }catch(error){dispose();throw error}
}
