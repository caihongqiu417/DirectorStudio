// From SkillStudio run "node native/build.mjs". ZIG may name a private Zig
// executable. Only the WASM module is needed by the browser distribution.
import { spawnSync } from 'node:child_process'
import { mkdirSync, readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createHash } from 'node:crypto'

const here=dirname(fileURLToPath(import.meta.url))
const dest=resolve(here,'../public')
mkdirSync(dest,{recursive:true})
const binary=resolve(dest,'runtime.wasm')
const compiler=process.env.ZIG||'zig'
const symbols=['sk_abi','sk_sample','sk_input','sk_entities','sk_output','sk_sample_motion','sk_motion',
  'sk_sample_origins','sk_origins']
const result=spawnSync(compiler,['c++','-std=c++20','-target','wasm32-freestanding',
  '-ffreestanding','-nostdlib','-fno-rtti','-fno-exceptions','-ffp-contract=off',
  '-O3','-Wall','-Wextra','-Werror','-Wl,--no-entry','-Wl,--strip-all',
  ...symbols.map(name=>'-Wl,--export='+name),'skill.cpp','-o',binary
],{cwd:here,stdio:'inherit'})
if(result.error)throw result.error
if(result.status!==0)process.exit(result.status??1)
const bytes=readFileSync(binary)
const {instance}=await WebAssembly.instantiate(bytes)
if(instance.exports.sk_abi()!==1)throw Error('Unexpected runtime ABI')
console.log('public/runtime.wasm', bytes.length, 'bytes, sha256',createHash('sha256').update(bytes).digest('hex'))
