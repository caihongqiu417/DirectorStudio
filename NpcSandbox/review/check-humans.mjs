// Real GLTFLoader and browser image decoders. No dev server or external requests.
import {chromium} from 'playwright-core'
import {fileURLToPath} from 'node:url'

const browser = await chromium.launch({
  channel: process.env.NPC_BROWSER || 'chrome',
  args: ['--disable-gpu', '--enable-unsafe-swiftshader', '--use-angle=swiftshader']
})
try {
  const page = await browser.newPage({viewport: {width: 1000, height: 600}})
  const problems = []
  page.on('pageerror', error => problems.push(error.message))
  page.on('console', c => { if (c.type() === 'error') problems.push(c.text()) })
  await page.route('**/*', async route => {
    const path = new URL(route.request().url()).pathname
    if (path === '/') return route.fulfill({contentType: 'text/html', body: `
      <style>body{margin:0}</style>
      <script type="importmap">{"imports":{"three":"/node_modules/three/build/three.module.js"}}</script>`})
    if (!/^\/(node_modules\/three\/.*\.js|app\/humans\/Harbor\w+\.glb)$/.test(path)) return route.abort()
    await route.fulfill({path: fileURLToPath(new URL('..' + path, import.meta.url))})
  })
  await page.goto('http://sandbox.test/')
  const results = await page.evaluate(async draw => {
    const T = await import('three')
    const {GLTFLoader} = await import('/node_modules/three/examples/jsm/loaders/GLTFLoader.js')
    const loader = new GLTFLoader()
    const assert = (ok, message) => { if (!ok) throw Error(message) }
    const results = []
    const stage = new T.Scene()
    for (const name of ['HarborPilot', 'HarborScholar']) {
      const {scene, animations} = await loader.loadAsync('/app/humans/' + name + '.glb')
      const find = n => scene.getObjectByName(n)
      const point = n => find(n).getWorldPosition(new T.Vector3())
      const meshes = [], bones = []
      scene.traverse(o => {
        if (o.isMesh) meshes.push(o)
        if (o.isBone) bones.push(o)
      })
      assert(bones.length === 163 && meshes.every(m => m.isSkinnedMesh), 'Skin binding')
      assert(meshes.every(m => m.material.map?.image?.width > 0), 'Texture decode')
      assert(find('FaceBody').material.normalMap?.image?.width > 0, 'Skin normal')
      assert(find('TiedHair').material.alphaTest > 0, 'Hair mask')
      // Covered inner sleeve seam, measured directly on the bind-space mesh.
      const shirt = find('Body').geometry.attributes.position
      let seamY = -Infinity
      for (let i = 0; i < shirt.count; i++) {
        const x = Math.abs(shirt.getX(i))
        if (x > .10 && x < .15) seamY = Math.max(seamY, shirt.getY(i))
      }
      const limit = name === 'HarborPilot' ? 1.36 : 1.215
      assert(seamY < limit && seamY > limit - .02, 'Shoulder fit ' + name)
      assert(point('eyeL').x > point('eyeR').x && point('eyeL').z > point('head').z, 'Axes')
      assert(animations.length === 1 && animations[0].duration === 2, 'Idle range')
      const mixer = new T.AnimationMixer(scene)
      mixer.clipAction(animations[0]).play()
      const pose = time => { mixer.setTime(time); scene.updateMatrixWorld(true) }
      pose(0)
      const wrist = point('wristL')
      pose(.5)
      const change = point('wristL').distanceTo(wrist)
      assert(change > .001 && change < .15, 'Idle motion')
      pose(0)
      const box = new T.Box3().setFromObject(scene, true)
      assert(box.max.y > 1.4 && box.max.y < 2.1 && Math.abs(box.min.y) < .1, 'Scale')
      const face = find('FaceBody')
      const morphMm = {}
      for (const key of ['Fcl_MTH_Joy', 'Fcl_BRW_Surprised', 'Fcl_EYE_Close', 'Fcl_MTH_A']) {
        for (const part of ['FaceBody', 'Tongue', 'Teeth', 'Brows']) {
          assert(key in find(part).morphTargetDictionary, part + ' ' + key)
          assert(find(part).morphTargetInfluences.every(x => x === 0), 'Non-neutral ' + part)
        }
        const delta = face.geometry.morphAttributes.position[face.morphTargetDictionary[key]]
        let max = 0
        const v = new T.Vector3()
        for (let i = 0; i < delta.count; i++) max = Math.max(max, v.fromBufferAttribute(delta, i).length())
        assert(max > .0001, 'Empty shape ' + key)
        morphMm[key] = +(1000 * max).toFixed(2)
      }
      const eyeY = point('eyeL').y
      results.push({name, meshes: meshes.length, eyeY, seamY, soleY: box.min.y, crownY: box.max.y,
                    idleWristMm: change * 1000, morphMm})
      scene.position.set(results.length === 1 ? -.20 : .20, -eyeY, 0)
      scene.rotation.y = results.length === 1 ? .27 : -.27
      stage.add(scene)
    }
    if (draw) {
      const renderer = new T.WebGLRenderer({antialias: true, preserveDrawingBuffer: true})
      renderer.setSize(1000, 600)
      document.body.append(renderer.domElement)
      const camera = new T.PerspectiveCamera(23, 5 / 3, .01, 10)
      camera.position.set(0, -.04, 1.3)
      stage.background = new T.Color(0x333b46)
      stage.add(new T.HemisphereLight(0xffeedd, 0x8fa5b0, 1.6))
      const key = new T.DirectionalLight(0xffedd6, 2.15)
      key.position.set(-2, 3, 3)
      stage.add(key)
      const rim = new T.DirectionalLight(0xb2e0ff, 3)
      rim.position.set(2, 2, -3)
      stage.add(rim)
      renderer.render(stage, camera)
    }
    return results
  }, Boolean(process.argv[2]))
  if (process.argv[2]) await page.screenshot({path: process.argv[2]})
  if (problems.length) throw Error(problems.join('\n'))
  console.log(JSON.stringify(results, null, 2))
} finally {
  await browser.close()
}
