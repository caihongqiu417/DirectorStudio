import {readFile} from 'node:fs/promises'
import {createTake} from '../../index.mjs'

const source=JSON.parse(await readFile(process.argv[2],'utf8'))
const shot=createTake(source)
try {
  for(let i=0;i<shot.length;i++) {
    const frame=shot.at(i)
    for(const event of frame.events)console.log(i,event.type,event.actorId,event.reason??'')
  }
} finally { shot.dispose() }
