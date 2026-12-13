import {homedir as reviewHome} from 'node:os'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { DoubleSide, Mesh, MeshBasicMaterial, Raycaster, Texture, TextureLoader, Vector3 } from 'three'
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { Session, blank, buildNavigation, compile } from '../../sdk/index.ts'
import { exchangeSchema } from '../../sdk/exchange.ts'
import { compileLandform } from '../../sdk/landform/bridge.ts'
import { createWalkPlayback } from '../../app/playability/traveller.ts'
import { bridgeRibbon } from '../../app/landform/bridge-render.ts'
import { disposeGeometry, Palette, TextureBank } from '../../renderer/kit.ts'
import { ribbon } from '../../renderer/routes.ts'
import { auditMesh } from '../landform/mesh.ts'

const docs = reviewHome() + '/Documents/ZaojingReview'
const input = resolve(process.argv[2] ?? join(docs, 'landform-source-1797094006029/bridge'))
const output = resolve(process.argv[3] ?? join(docs, 'play-scene-1212-b/bridge'))
const hash = bytes => createHash('sha256').update(bytes).digest('hex')
const profiles = [
  { label: 'adult', radius: .28, height: 1.75 },
  { label: 'short', radius: .28, height: 1.55 },
  { label: 'broad', radius: .80, height: 1.55 },
]
// Importing the public project reader also initializes the editor's vegetation
// textures. This fixture has no assets, so avoid creating browser <img> tags
// while importing it in Node. The archive writer/reader run unmodified.
const textureLoad = TextureLoader.prototype.load
let projectFiles
try {
  TextureLoader.prototype.load = () => new Texture()
  projectFiles = await import('../../app/files.ts')
} finally { TextureLoader.prototype.load = textureLoad }
const fps = 30, speed = 1.55, resolution = .125
const sources = []
for (const name of ['rolled-low.json', 'rolled-low-reverse.json']) {
  const path = join(input, name), bytes = await readFile(path)
  sources.push({ path, sha256: hash(bytes), data: JSON.parse(bytes) })
}
for (const id of ['upper', 'lower']) {
  const drawn = sources.map(s => s.data.ops.find(op => op.node?.id === id).node)
  const reversed = structuredClone(drawn[1])
  reversed.body.points.reverse()
  assert.deepEqual(drawn[0], reversed)
}
await mkdir(output, { recursive: true })
const out = await mkdtemp(join(output, 'run-'))
const save = (name, data) => writeFile(join(out, name), data, { flag: 'wx' })

function graph(site, path, reverseBuild, profile) {
  const markers = [
    { id: 'a', path, t: reverseBuild ? 1 : 0 }, { id: 'b', path, t: reverseBuild ? 0 : 1 },
  ]
  return buildNavigation(site, { worldId: site.world.id, markers },
    { radius: profile.radius, height: profile.height, resolution })
}

function tryWalk(site, path, profile) {
  const playback = createWalkPlayback(site, path, { radius: profile.radius, height: profile.height }, speed)
  let frames = 0, distanceM = 0
  while (playback.state.status === 'walking') {
    const frame = playback.step(1 / fps)
    distanceM += frame.moved
    assert.ok(++frames <= fps * 60, '步行超时')
  }
  return { status: playback.state.status, end: playback.state.feet, frames, seconds: frames / fps, distanceM }
}

// The two road renderers emit world-space mesh positions. Write only the
// bridge, in metres, without textures, then measure the bytes read from disk.
// The public exchange pipeline additionally bakes textures using WebGL.
async function roundtrip(site, renderer, name, lowerFeet) {
  const bank = new TextureBank(), palette = new Palette(site.world, bank)
  const root = renderer(site.ground, site.ground.roads.get('upper'), palette)
  const material = new MeshBasicMaterial({ side: DoubleSide })
  const fileReader = Object.getOwnPropertyDescriptor(globalThis, 'FileReader')
  let imported
  try {
    root.traverse(mesh => { if (mesh instanceof Mesh) mesh.material = material })
    if (!fileReader) Object.defineProperty(globalThis, 'FileReader', { configurable: true, value: class {
      readAsArrayBuffer(blob) { blob.arrayBuffer().then(result => { this.result = result; this.onloadend?.() }) }
    } })
    const glb = await new GLTFExporter().parseAsync(root, { binary: true })
    await save(name, Buffer.from(glb))
    const data = await readFile(join(out, name))
    imported = (await new GLTFLoader().parseAsync(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength), '')).scene
    imported.updateMatrixWorld(true)
    const children = [], up = new Vector3(0, 1, 0), ray = new Raycaster()
    imported.traverse(mesh => { if (mesh instanceof Mesh) children.push(mesh) })
    const triangles = children.reduce((n, mesh) => n + (mesh.geometry.index?.count ?? mesh.geometry.attributes.position.count) / 3, 0)
    let lowest = null
    for (const at of lowerFeet) {
      ray.set(new Vector3(...at), up)
      const hit = ray.intersectObjects(children, false)[0]
      if (hit && (!lowest || hit.distance < lowest.headroomM)) lowest = { at, headroomM: hit.distance }
    }
    assert.ok(triangles && lowest, '读回 GLB 桥下未命中')
    return { file: name, sha256: hash(data), bytes: data.length, triangles, lowestCenterRay: lowest }
  } finally {
    if (!fileReader) Reflect.deleteProperty(globalThis, 'FileReader')
    if (imported) imported.traverse(m => { if (m instanceof Mesh) { m.geometry.dispose(); m.material.dispose() } })
    disposeGeometry(root); material.dispose(); palette.dispose(); bank.dispose()
  }
}

const builds = [], rows = []
for (const [i, { path: inputPath, sha256, data }] of sources.entries()) {
  const reverse = Boolean(i), build = reverse ? 'reverse' : 'forward'
  const session = new Session(blank('桥梁实测', 347, 'bridge'))
  const preview = session.propose(data.ops)
  session.approve(preview.id)
  const worldFile = build + '.zaojing'
  const archive = await projectFiles.saveProject(session.world, new Map())
  await save(worldFile, Buffer.from(await archive.arrayBuffer()))
  const saved = await readFile(join(out, worldFile))
  const reopened = await projectFiles.openProject(new File([saved], worldFile))
  assert.deepEqual(reopened.world, session.world)
  assert.equal(reopened.media.size, 0)
  const base = compile(reopened.world)
  const feet = Object.fromEntries(['upper', 'lower'].map(path => [path,
    graph(base, path, reverse, profiles[0]).route('a', 'b').points]))
  const versions = []
  for (const [version, site, renderer] of [
    ['public', base, ribbon], ['experimental', compileLandform(base), bridgeRibbon],
  ]) {
    const proxySchema = exchangeSchema.shape.obstacles.safeParse(site.obstacles)
    const glb = await roundtrip(site, renderer, build + '-' + version + '.glb', feet.lower)
    versions.push({ version, proxies: site.obstacles.length, proxySchemaValid: proxySchema.success,
      proxySchemaError: proxySchema.success ? null : proxySchema.error.issues[0], glb })
    for (const path of ['lower', 'upper']) for (const profile of profiles) {
      const nav = graph(site, path, reverse, profile)
      const audit = await auditMesh(site, feet[path], path, { radius: profile.radius, height: profile.height,
        source: version === 'public' ? 'renderer' : 'structure' })
      const metric = { samples: audit.samples, headroomM: audit.minHeadroomM, lowest: audit.lowest,
        blockers: audit.blocked.length, footErrorM: audit.maxAbsM, missingSupports: audit.missingDeck.length }
      for (const [from, to] of [['a', 'b'], ['b', 'a']]) {
        const journey = nav.route(from, to)
        const walk = tryWalk(site, from === 'a' ? feet[path] : [...feet[path]].reverse(), profile)
        rows.push({ build, version, path, from, to, ...profile,
          nav: journey ? { reachable: true, lengthM: journey.length, minWidthM: journey.minWidth,
            headroomM: Number.isFinite(journey.minHeadroom) ? journey.minHeadroom : null } :
            { reachable: false, reasons: [...new Set(nav.rejections.filter(r => r.source === path).map(r => r.reason))] },
          walk, mesh: metric })
      }
    }
  }
  builds.push({ build, inputPath, sha256, worldFile, worldSHA256: hash(saved),
    projectReopened: true, versions })
}
assert.equal(rows.length, 48)
// Each assertion has an independent numerical or measured counterpart; a
// future change to public bridge handling should trigger a review of the note.
for (const row of rows.filter(r => r.path === 'lower' && r.label === 'adult')) {
  if (row.version === 'experimental') {
    assert.equal(row.nav.reachable, false)
    assert.equal(row.walk.status, 'blocked')
    assert.ok(row.mesh.blockers > 0)
  }
}
await save('results.json', JSON.stringify({ coordinates: 'right-handed, metres, Y up; ground XZ',
  fps, speedMps: speed, navigationResolutionM: resolution, profiles, builds, rows }, null, 2))
console.log(out)
