import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {mixStems,mixTimeline,wav,type Stems} from './index.js'
import type {prepare} from './sources.js'
import type {Sequence} from '../../sdk/kit.js'

const db=(x:number)=>20*Math.log10(x)
type Input=ReturnType<typeof prepare>['options']
export function review(input:Input,seq:Sequence,full:Stems,bytes:Buffer){
  const {events,sampleRate:sr,sfx,mix}=input
  const other=mixStems({...input,mix:{...mix,ducking:false}})
  const n=full.left.length
  const hash=createHash('sha256').update(bytes).digest('hex')
  assert.equal(createHash('sha256').update(wav(mixTimeline(input),sr)).digest('hex'),hash)
  assert.equal(bytes.length,44+n*4)
  let peak=0,energy=0,stemError=0,pcmError=0
  for(const side of ['left','right'] as const){
    for(let i=0;i<n;i++){
      const x=full[side][i]
      peak=Math.max(peak,Math.abs(x))
      energy+=x*x
      stemError=Math.max(stemError,Math.abs(x-full.music[side][i]-full.sfx[side][i]))
      pcmError=Math.max(pcmError,Math.abs(x-bytes.readInt16LE(44+i*4+(side==='left'?0:2))/32767))
    }
  }
  assert.ok(peak<=.890001&&stemError<1e-6&&pcmError<=.50001/32767)
  const timings=[]
  for(const [idx,e] of events.entries()){
    if(e.kind!=='contact')continue
    const cast=seq.casts.find(c=>c.skill.id===e.skillId)!
    const expected=cast.start+cast.contacts.find(c=>c.shot===e.shot&&c.target===e.target)!.time
    const alone=mixTimeline({...input,music:undefined,events:[e],sfx:[sfx[idx]]})
    const control=Buffer.from(wav(alone,sr))
    let i=0
    while(i<n&&Math.abs(control.readInt16LE(44+i*4))/32767<.009)i++
    const scheduled=Math.round(expected*sr)
    const onsetMs=1000*(i/sr-expected)
    assert.ok(onsetMs>=-.01&&onsetMs<=12)
    let old=0,post=0,fx=0
    for(let j=scheduled;j<Math.min(scheduled+Math.round(sr*.09),n);j++){
      for(const side of ['left','right'] as const){
        old+=other.music[side][j]**2
        post+=full.music[side][j]**2
        fx+=alone[side][j]**2
      }
    }
    const frames=[]
    for(const fps of [24,30,60]){
      let f=0
      for(;f<=Math.ceil(seq.span*fps);f++){
        const layer=seq.sample(f/fps).layers.find(l=>l.cast.index===cast.index)
        if(layer?.frame.contacts.some(c=>c.shot===e.shot&&c.target===e.target))break
      }
      const visualMinusAudioMs=1000*(f/fps-i/sr)
      assert.ok(visualMinusAudioMs>=-12&&visualMinusAudioMs<=1000/fps+.1)
      frames.push({fps,frame:f,visualMinusAudioMs})
    }
    timings.push({expected,scheduled,quantizeMs:1000*(scheduled/sr-expected),onset:i,onsetMs,
      duckDb:db(Math.sqrt(post/old)),contactOverMusicDb:db(Math.sqrt(fx/post)),frames})
  }
  const times=[]
  for(let run=0;run<12;run++){
    const start=performance.now()
    const current=mixTimeline(input)
    times.push(performance.now()-start)
    assert.deepEqual(current.left,full.left)
    assert.deepEqual(current.right,full.right)
  }
  const blocks=7
  for(let j=0;j<blocks;j++){
    const start=Math.round(n*j/blocks),stop=Math.round(n*(j+1)/blocks)
    const block=mixTimeline({...input,start:start/sr,length:(stop-start)/sr})
    for(const side of ['left','right'] as const)assert.deepEqual(block[side],full[side].slice(start,stop))
  }
  times.sort((a,b)=>a-b)
  return {hash,n,peak,rmsDb:db(Math.sqrt(energy/(2*n))),stemError,pcmError,blocks,medianMs:(times[5]+times[6])/2,
    timings}
}
