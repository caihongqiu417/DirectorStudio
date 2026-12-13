import {mountLook} from '../../app/lookdev/panel.js'
import {scenes} from './scenes.js'

const lab=mountLook(document.body.appendChild(document.createElement('div')),scenes)
void lab.ready.then(()=>Object.assign(window,{lab}))
