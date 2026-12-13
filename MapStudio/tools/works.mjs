import {existsSync} from 'node:fs'
import {join} from 'node:path'
import {homedir} from 'node:os'

// Local sample installation. The editor never scans the review tree.
// Set ZAOJING_WORKS to a different, explicitly published folder to share a collection.
const env=process.env
const home=join(homedir(),'Documents','ZaojingReview')
env.MAP_DIST||=join(home,'works-room02','dist')
env.ZAOJING_PORT||='48239'
const shelf=join(home,'作品架')
if(!env.ZAOJING_WORKS&&existsSync(join(shelf,'index.json')))env.ZAOJING_WORKS=shelf
const weights=join(home,'NeuralStream-1213','v4')
const python=env.ZAOJING_VIDEO_PYTHON||join(home,'stream','env','Scripts','python.exe')
if(!env.ZAOJING_STREAM_WEIGHTS&&existsSync(python)&&['block','surface'].every(k=>existsSync(join(weights,k+'.json')))){
  env.ZAOJING_STREAM_WEIGHTS=weights
  env.ZAOJING_VIDEO_PYTHON=python
}
env.PYTHONDONTWRITEBYTECODE='1'
await import('./open.mjs')
