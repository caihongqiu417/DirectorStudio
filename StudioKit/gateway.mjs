import { createReadStream } from 'node:fs'
import { readFile, stat } from 'node:fs/promises'
import { request } from 'node:http'
import { resolve } from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'

const files = new Map(Object.entries({
  '/':'StudioKit/index.html','/workspace.js':'StudioKit/workspace.js',
  '/player.js':'StudioKit/player.js','/player.css':'StudioKit/player.css',
  '/avatars.js':'StudioKit/avatars.js','/play-runtime.js':'StudioKit/sdk/dist/play-runtime.js',
  '/shell.css':'StudioKit/shell.css','/theme.css':'StudioKit/theme.css',
  '/project.mjs':'StudioKit/sdk/project.mjs','/embed.js':'StudioKit/embed.js',
  '/reel.mp4':'StudioKit/DirectorStudio-Play.mp4',
  '/demo/map':'StudioKit/showcase/mountain.zaojing',
  '/demo/npc':'StudioKit/showcase/performance.npc.json',
  '/demo/physics':'StudioKit/showcase/reopened.json',
  '/demo/skill':'StudioKit/showcase/impact.skillproject',
  '/samples.json':'StudioKit/showcase/samples.json',
  '/report.json':'StudioKit/showcase/report.json'
}))
for(const key of ['cover','map','npc','physics','skill'])files.set('/media/'+key+'.webp','StudioKit/media/'+key+'.webp')
for(const asset of ['interaction-panel.js','interaction-panel.css','habitat.js',
    ...['wind','groundprint','foley','canopy','field','surface','stance'].map(k=>k+'-view.js')])
  files.set('/'+asset,'StudioKit/'+asset)
const mime={html:'text/html; charset=utf-8',css:'text/css',mjs:'text/javascript',js:'text/javascript',mp4:'video/mp4',json:'application/json',webp:'image/webp'}
const prefix=/^\/studio\/(map|npc|skill|physics|timeline)(\/.*)$/
function decorate(page,id){
  const scripts='<script src="/embed.js"></script>'
  page=page.replace(/<html([^>]*)>/i,(_,attrs)=>'<html data-module="'+id+'"'+attrs+'>')
  if(page.includes('<head>'))page=page.replace('<head>','<head>'+scripts)
  else page=page.replace('<meta charset="utf-8">','<meta charset="utf-8">'+scripts)
  const style='<link rel="stylesheet" href="/theme.css">'
  return page.includes('</head>')?page.replace('</head>',style+'</head>'):page.replace('</style>','</style>'+style)
}
function send(res,code,text){
  if(!res.headersSent)res.writeHead(code,{'Content-Type':'text/plain;charset=UTF-8'})
  res.end(text)
}
function localFile(res,req,path){
  return stat(path).then(s=>{
    if(!s.isFile())return send(res,404,'')
    const type=mime[path.split('.').pop()]||'application/octet-stream'
    let start=0,end=s.size-1,code=200
    res.setHeader('Content-Type',type)
    if(type==='video/mp4'){
      res.setHeader('Accept-Ranges','bytes')
      const range=req.headers.range?.match(/^bytes=(\d+)-(\d*)$/)
      if(range){
        start=Number(range[1])
        if(range[2])end=Math.min(end,Number(range[2]))
        if(start>end)return send(res,416,'')
        code=206
        res.setHeader('Content-Range','bytes '+start+'-'+end+'/'+s.size)
      }
    }
    res.writeHead(code,{'Content-Length':end-start+1})
    if(req.method==='HEAD')return res.end()
    return pipeline(createReadStream(path,{start,end}),res)
  })
}
function upstream(req,res,origin,path){
  // Never derive the upstream address from headers, a query string or a client URL.
  const service=new URL(origin)
  const headers={host:service.host}
  for(const key of ['content-type','content-length','accept','range']){
    if(req.headers[key])headers[key]=req.headers[key]
  }
  if(req.headers.origin)headers.origin=origin
  return new Promise((ok,fail)=>{
    const proxy=request({host:'127.0.0.1',port:service.port,path,method:req.method,headers},ok)
    proxy.on('error',fail)
    res.on('close',()=>{if(!res.writableFinished)proxy.destroy()})
    req.pipe(proxy)
  })
}
export function gateway(root,ports,gamePath){
  return async(req,res)=>{
    const own='127.0.0.1:'+req.socket.localPort
    if(req.headers.host!==own||req.headers.origin&&req.headers.origin!=='http://'+own||
       !['GET','HEAD','POST'].includes(req.method)||req.method==='POST'&&!req.headers.origin)
      return send(res,403,'')
    res.setHeader('X-Content-Type-Options','nosniff')
    res.setHeader('Referrer-Policy','same-origin')
    res.setHeader('Cross-Origin-Resource-Policy','same-origin')
    res.setHeader('Content-Security-Policy',"frame-ancestors 'self'; object-src 'none'")
    res.setHeader('Cache-Control','no-store')
    try{
      const url=new URL(req.url,'http://'+own)
      if(url.host!==own)return send(res,400,'')
      const name=url.pathname
      if(gamePath&&name==='/game.directorproject'&&req.method==='GET')
        return await localFile(res,req,gamePath)
      if(files.has(name)&&req.method!=='POST')return await localFile(res,req,resolve(root,files.get(name)))
      if(name==='/ports'&&req.method==='GET'){
        res.setHeader('Content-Type','application/json')
        return res.end(JSON.stringify(ports))
      }
      let [,id,path]=name.match(prefix)||[]
      if(!id){
        // Browser import maps, image sources, workers and WASM may use root-relative URLs.
        if(/^\/(app|sdk|examples|review|node_modules)\//.test(name))id='npc'
        else if(name.startsWith('/data/')||name.startsWith('/api/works/'))id='map'
        else if(/^\/(models|actors|blocks)\/|^\/runtime\.wasm$/.test(name))id='skill'
        else return send(res,404,'')
        path=name
      }
      if(id==='timeline'&&path==='/'&&req.method==='GET'){
        res.setHeader('Content-Type',mime.html)
        return res.end(decorate(await readFile(resolve(root,'MapStudio/physics/dist/studio.html'),'utf8'),id))
      }
      if(id==='physics'){
        if(req.method!=='GET')return send(res,405,'')
        const base=resolve(root,'MapStudio/physics/cloth')
        if(path==='/'){
          res.setHeader('Content-Type',mime.html)
          return res.end(decorate(await readFile(resolve(base,'workbench.html'),'utf8'),id))
        }
        if(!/^\/(?:[a-z0-9_-]+\/)*[a-z0-9_-]+\.mjs$/i.test(path))return send(res,404,'')
        return await localFile(res,req,resolve(base,path.slice(1)))
      }
      if(!ports[id]||path.startsWith('//')||req.method==='POST'&&!path.startsWith('/api/'))return send(res,404,'')
      const reply=await upstream(req,res,ports[id],path+url.search)
      if(path==='/'&&reply.statusCode===200&&req.method==='GET'){
        const data=await new Response(Readable.toWeb(reply)).text()
        res.setHeader('Content-Type',mime.html)
        if(id==='map')res.setHeader('Content-Security-Policy',reply.headers['content-security-policy'].replace("frame-ancestors 'none'","frame-ancestors 'self'"))
        return res.end(decorate(data,id))
      }
      for(const key of ['content-type','content-length','content-range','cache-control','accept-ranges']){
        if(reply.headers[key])res.setHeader(key,reply.headers[key])
      }
      res.writeHead(reply.statusCode)
      await pipeline(reply,res)
    }catch(error){
      if(!res.destroyed)send(res,error.code==='ENOENT'?404:502,'读取模块失败')
    }
  }
}
