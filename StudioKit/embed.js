// Inline editors keep the same request paths and local servers as standalone use.
window.__directorStudio = true
// Allocate model attributes in the renderer's realm for Three's typed-array checks.
if(document.documentElement.dataset.module==='map')window.directorActors=()=>import('/avatars.js')
if(document.documentElement.dataset.module==='map')window.directorEnvironment=()=>import('/habitat.js')
const endpoint='/studio/'+document.documentElement.dataset.module
const originalFetch=window.fetch.bind(window)
window.fetch=(input,options)=>{
  if(typeof input==='string'&&input.startsWith('/api/'))input=endpoint+input
  else if(input instanceof URL&&input.origin===location.origin&&input.pathname.startsWith('/api/'))
    input=endpoint+input.pathname+input.search
  return originalFetch(input,options)
}
window.addEventListener('keydown',event=>{
  if((event.ctrlKey||event.metaKey)&&event.key.toLowerCase()==='s'&&!event.altKey){
    event.preventDefault()
    event.stopImmediatePropagation()
    window.parent.postMessage('director-save',location.origin)
  }
},true)
window.addEventListener('message',event=>{
  if(event.origin===location.origin&&event.source===window.parent&&event.data==='director-hide'){
    for(const media of document.querySelectorAll('audio,video'))media.pause()
    const toggle=document.querySelector('#play')
    if(toggle?.textContent.trim()==='暂停')toggle.click()
    document.querySelector('button[aria-label="暂停"]')?.click()
    if(document.pointerLockElement)document.exitPointerLock()
  }
})
