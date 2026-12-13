import {run} from './browser.mjs'
import {pathToFileURL} from 'node:url'
import {out} from './serve.mjs'
import {join} from 'node:path'
await run(async({page,snap,button,save})=>{
 await page.goto(pathToFileURL(join(out,'editor.html')).href)
 const ready=()=>page.locator('body[data-ready=true]').waitFor({timeout:30000})
 await ready()
 await snap('empty')
 await button('摆入群岛')
 await ready()
 await snap('editor-candidate')
 await button('确认修改')
 await ready()
 await save('trial-ui',()=>button('保存工程'))
 await button('显示范围')
 await snap('editor-range')
 await button('净画面')
 await snap('editor-clean')
})
