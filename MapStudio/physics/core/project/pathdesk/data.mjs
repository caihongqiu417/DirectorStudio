import {paths} from '../castpath/load.mjs'
import {digest} from '../castdesk/session.mjs'
export async function prepare(home){
  const jobs=[]
  for await(const job of paths(home))jobs.push(job)
  if(!jobs.length)throw Error('没有通过取样核对的作品')
  const buffer=Buffer.from(JSON.stringify(jobs))
  return {jobs,buffer,digest:await digest(buffer)}
}
