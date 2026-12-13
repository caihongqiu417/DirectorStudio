import {projectSchema,emptyProject,type Project} from '../sdk/document.js'

const legacy='starloom.project.1'
function database(){
  return new Promise<IDBDatabase>((resolve,reject)=>{
    const request=indexedDB.open('starloom',1)
    request.onupgradeneeded=()=>request.result.createObjectStore('projects')
    request.onsuccess=()=>resolve(request.result)
    request.onerror=()=>reject(request.error)
    request.onblocked=()=>reject(Error('无法打开本机缓存'))
  })
}
const slot='latest'
export async function recent(){
  try{
    const db=await database()
    try{
      const value=await new Promise<unknown>((resolve,reject)=>{
        const request=db.transaction('projects').objectStore('projects').get(slot)
        request.onsuccess=()=>resolve(request.result)
        request.onerror=()=>reject(request.error)
      })
      if(value)return projectSchema.parse(value)
    }finally{db.close()}
  }catch{}
  try{const previous=localStorage.getItem(legacy);if(previous)return projectSchema.parse(JSON.parse(previous))}catch{}
  return emptyProject()
}
let pending=Promise.resolve()
export function remember(p:Project){
  const task=pending.then(async()=>{
    const db=await database()
    try{
      await new Promise<void>((resolve,reject)=>{
        const tx=db.transaction('projects','readwrite')
        tx.oncomplete=()=>resolve()
        tx.onabort=()=>reject(tx.error)
        tx.onerror=()=>reject(tx.error)
        tx.objectStore('projects').put(p,slot)
      })
    }finally{db.close()}
  })
  pending=task.catch(()=>{})
  return task
}
