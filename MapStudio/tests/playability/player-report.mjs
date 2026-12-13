import { open, readFile, stat, writeFile } from 'node:fs/promises'
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { pathToFileURL } from 'node:url'

const projects = [
  ['street.zaojing', '木箱挡路的街道'], ['cleared.zaojing', '移开木箱的街道'],
  ['from-empty.zaojing', '从空地摆出的方块'], ['existing.zaojing', '河湾集市'],
]
const records = [
  ['blocked.json', '受阻时的测量'], ['cleared.json', '移开后的测量'], ['player-review.json', '脚点与机位'],
]

async function header(path, size) {
  const file = await open(path, 'r')
  try {
    const bytes = Buffer.alloc(size)
    if ((await file.read(bytes, 0, size, 0)).bytesRead !== size) throw Error('素材不完整 ' + path)
    return bytes
  } finally { await file.close() }
}

async function pngSize(path) {
  const bytes = await header(path, 24)
  if (bytes.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a') throw Error('无效的 PNG ' + path)
  return [bytes.readUInt32BE(16), bytes.readUInt32BE(20)]
}

async function videoFile(path) {
  if ((await header(path, 12)).toString('ascii', 4, 8) !== 'ftyp') throw Error('无效的 MP4 ' + path)
}

// The page and both videos are local. Preserve spaces, # and Chinese filenames.
function localHref(folder, path) {
  const name = relative(folder, path)
  if (isAbsolute(name)) throw Error('把离线录像放到与查看页相同的磁盘后即可使用相对链接。')
  return name.split(sep).map(encodeURIComponent).join('/')
}

async function fixedMovie(folder, path) {
  if (!path) return ''
  const file = resolve(path)
  if (file === resolve(folder, 'session.mp4')) throw Error('逐帧录像和现场实录指向了同一文件。')
  await videoFile(file)
  let caption = '按作品时间逐帧取景，再按作品帧率播放。'
  try {
    const meta = JSON.parse(await readFile(join(dirname(file), 'film.json'), 'utf8'))
    if (Number.isFinite(meta.fps) && meta.fps > 0 && Number.isFinite(meta.fixedDtSeconds) && meta.fixedDtSeconds > 0)
      caption = `每帧推进 ${meta.fixedDtSeconds} 秒作品时间，按 ${meta.fps} 帧/秒播放。`
  } catch (err) { if (err.code !== 'ENOENT') throw err }
  return `<details><summary>逐帧看动作</summary><figure><video controls playsinline preload="none" aria-label="逐帧动作回放" src="${localHref(folder, file)}"></video><figcaption>${caption}</figcaption></figure></details>`
}

export async function renderPlayerReport(folder, run, offlinePath) {
  const pair = ['04-close', '05-collision'].map(id => run.moments.find(m => m.name === id))
  if (!pair[0]?.camera || !pair[1]?.camera || JSON.stringify(pair[0].camera) !== JSON.stringify(pair[1].camera))
    throw Error('两张照片的机位不同，无法叠放。')
  const [scene, collision, poster] = await Promise.all(['04-close.png', '05-collision.png', '03-blocked.png']
    .map(name => pngSize(join(folder, name))))
  if (!scene[0] || !scene[1] || scene.join() !== collision.join()) throw Error('对照图的像素尺寸不同。')
  const recordedProjects = projects.filter(([file]) => {
    if (file === 'existing.zaojing') return run.moments.some(m => m.name === '11-market')
    if (file === 'from-empty.zaojing') return run.moments.some(m => m.name === '01-placed')
    return true
  })
  for (const [file] of [...recordedProjects, ...records]) {
    const info = await stat(join(folder, file))
    if (!info.isFile() || !info.size) throw Error('缺少工程或记录 ' + file)
  }
  const offline = await fixedMovie(folder, offlinePath)
  const { video } = run
  if (video) await videoFile(join(folder, 'session.mp4'))
  const meta = []
  if (Number.isFinite(video?.duration)) meta.push(video.duration.toFixed(1) + ' 秒')
  if (Number.isFinite(video?.sourceHz)) meta.push('现场采集平均 ' + video.sourceHz.toFixed(2) + ' 帧/秒')
  if (Number.isFinite(video?.fps)) meta.push('输出 ' + video.fps + ' 帧/秒')
  const list = files => files.map(([name, title]) => `<a href="${name}" download>${title}<span aria-hidden="true">↓</span></a>`).join('')
  return `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>造境 · 街上试走</title>
<style>
:root{color-scheme:dark;--ink:#131311;--panel:#1c1c19;--text:#f4f0e8;--muted:#b5b1a6;--brass:#dcb774;--edge:#444039}
*{box-sizing:border-box}body{margin:0;background:var(--ink);color:var(--text);font:16px/1.55 "Microsoft YaHei UI",system-ui,sans-serif}
main{max-width:1560px;margin:auto;padding:0 clamp(12px,3vw,48px) 48px}header{display:flex;align-items:center;gap:14px;min-height:64px}
header span{color:var(--brass);padding-right:14px;border-right:1px solid var(--edge);font-weight:600}
h1{font-family:inherit;font-weight:600;font-size:clamp(19px,2.2vw,30px);line-height:1.2;margin:0}
figure{margin:0}video,.still{display:block;width:100%;height:auto;background:#10100f}
.hero :is(video,img){max-height:calc(100svh - 130px);object-fit:contain}
figcaption,.hint{font-size:14px;color:var(--muted);margin:8px 0 15px}
details{border-top:1px solid var(--edge)}details:last-child{border-bottom:1px solid var(--edge)}
summary{cursor:pointer;list-style:none;display:flex;justify-content:space-between;align-items:center;gap:1em;padding:16px 2px;font-weight:600}
summary::-webkit-details-marker{display:none}summary:after{content:'＋';color:var(--brass)}details[open]>summary:after{content:'−'}
a{color:var(--brass);text-underline-offset:.2em}a:focus-visible,summary:focus-visible,.pair:focus-within{outline:2px solid var(--brass);outline-offset:2px}
.pair{position:relative;isolation:isolate;--split:50%;aspect-ratio:${scene[0]}/${scene[1]};background:var(--panel)}
.pair img{position:absolute;inset:0;width:100%;height:100%}.debug{clip-path:inset(0 0 0 var(--split))}
.handle{position:absolute;left:var(--split);top:0;bottom:0;border-left:2px solid var(--brass);pointer-events:none}
.handle:after{content:'↔';position:absolute;top:50%;transform:translate(-50%,-50%);background:var(--brass);color:var(--ink);border-radius:20px;padding:1px 8px}
.tag{position:absolute;top:12px;padding:3px 9px;background:#131311d9;color:var(--text);font-size:13px}.left{left:12px}.right{right:12px}
.pair input{position:absolute;inset:0;margin:0;width:100%;height:100%;opacity:0;cursor:ew-resize;direction:ltr}
.files{display:flex;gap:8px 12px;flex-wrap:wrap;margin-bottom:12px}.files a{display:inline-flex;align-items:center;gap:12px;padding:5px 9px;background:var(--panel);text-decoration:none}.files a:hover{text-decoration:underline}
.files a span{color:var(--muted)}@media(max-width:560px){header{min-height:52px}.hint,figcaption{font-size:13px}}
</style></head><body><main>
<header><span>造境</span><h1>街上试走</h1></header>
<figure class="hero">${video
  ? `<video controls playsinline preload="metadata" width="${poster[0]}" height="${poster[1]}" poster="03-blocked.png" src="session.mp4" aria-label="现场原速试走"></video><figcaption>现场原速实录 · ${meta.join(' · ')}</figcaption>`
  : '<img class="still" src="03-blocked.png" alt="人物在木箱前停住"><figcaption>现场试走截图</figcaption>'}</figure>
<details><summary>木箱为什么挡路？</summary>
<div class="pair"><img loading="lazy" src="04-close.png" alt="停在木箱旁的人物"><img loading="lazy" class="debug" src="05-collision.png" alt="同机位的人物和木箱碰撞范围">
<span aria-hidden="true" class="handle"></span><span class="tag left">场景</span><span class="tag right">碰撞</span>
<input id="split" type="range" min="0" max="100" value="50" aria-label="对照场景和碰撞" aria-describedby="hint"></div>
<p id="hint" class="hint">左右拖动，或按方向键。 <a href="04-close.png">场景原图</a> · <a href="05-collision.png">碰撞原图</a></p></details>
${offline}<details><summary>下载工程与测量记录</summary><div class="files">${list(recordedProjects)}</div><div class="files">${list(records)}</div></details>
</main><script>const slider=document.getElementById('split');slider.addEventListener('input',()=>slider.parentElement.style.setProperty('--split',slider.value+'%'))</script></body></html>`
}

export async function writePlayerReport(folder, run, offlinePath) {
  await writeFile(join(folder, 'index.html'), await renderPlayerReport(folder, run, offlinePath))
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  if (!process.argv[2]) throw Error('用法：node player-report.mjs 实录目录 [逐帧录像.mp4]')
  const folder = resolve(process.argv[2])
  await writePlayerReport(folder, JSON.parse(await readFile(join(folder, 'player-review.json'), 'utf8')), process.argv[3])
}
