import * as T from 'three'
import type { XYZ } from '../../../sdk/index.js'
import type { SceneView } from '../../set.js'
import type { Viewport } from '../../viewport.js'

const up = new T.Vector3(0, 1, 0)

/** Physical dimensions (metres) used by both the visible mesh and a
 * conservative planning envelope before the lens has its final orientation. */
export const fixtureSize=Object.freeze({
  lensFront:.03,lensRear:.13,lensRadius:.103,rearRadius:.067,
  poleTop:.019,poleFoot:.027,footTop:.125,footRadius:.155,footHeight:.039,
  standoff:.14,collarDepth:.11,bracketRadius:.032,collarRadius:.07
})

export function mountRecord(note: string) {
  try {
    const p = JSON.parse(note)
    if (p?.type !== 'local-light/mount@1') return
    const normal: XYZ | undefined = Array.isArray(p.normal) && p.normal.length === 3 && p.normal.every(Number.isFinite)
      ? p.normal : undefined
    return {kind: String(p.kind), height: Number(p.height), normal}
  } catch { return }
}

// Spotlights in buildView use local -Y and a full included angle in degrees.
// Keep their emitter and target. Geometry is derived from confirmed node data
// or the detached proposal snapshot and belongs to that view only.
function equipment(parent: T.Object3D, record: NonNullable<ReturnType<typeof mountRecord>>) {
  const group = new T.Group()
  const metal = new T.MeshStandardMaterial({color: 0x4a5557, metalness: .55, roughness: .5})
  function tube(a: T.Vector3, b: T.Vector3, radiusA: number, radiusB: number) {
    const axis = b.clone().sub(a)
    const mesh = new T.Mesh(new T.CylinderGeometry(radiusB, radiusA, axis.length(), 16), metal)
    mesh.position.copy(a).add(b).multiplyScalar(.5)
    mesh.quaternion.setFromUnitVectors(up, axis.normalize())
    mesh.receiveShadow = true
    group.add(mesh)
  }
  const s=fixtureSize
  tube(new T.Vector3(0,-s.lensFront,0), new T.Vector3(0,s.lensRear,0), s.lensRadius, s.rearRadius)
  const inverse = parent.getWorldQuaternion(new T.Quaternion()).invert()
  if (record.kind === 'stand' && record.height > .08 && Number.isFinite(record.height)) {
    const down = up.clone().negate().applyQuaternion(inverse)
    const base = down.clone().multiplyScalar(record.height)
    const foot = base.clone().addScaledVector(down,-s.footHeight)
    tube(new T.Vector3(), foot, s.poleTop, s.poleFoot)
    tube(foot, base, s.footTop, s.footRadius)
  } else if (record.normal) {
    const inward = new T.Vector3(...record.normal).normalize().negate().applyQuaternion(inverse)
    const back = inward.clone().multiplyScalar(s.standoff)
    const collar = inward.clone().multiplyScalar(s.collarDepth)
    tube(new T.Vector3(), collar, s.bracketRadius, s.bracketRadius)
    tube(collar, back, s.collarRadius, s.collarRadius)
  }
  parent.add(group)
  return () => {
    group.removeFromParent()
    for (const child of group.children) (child as T.Mesh).geometry.dispose()
    metal.dispose()
  }
}

/** Install once per Viewport before its first show(). A draw can switch
 * between two cached worlds without rebuilding emitters or their shadow maps. */
export function installLocalLights(viewport: Viewport) {
  const originalDraw = viewport.draw
  const installed = new Map<SceneView, () => void>()
  function prepare(view: SceneView) {
    const undo: (() => void)[] = []
    const originalDispose = view.dispose
    for (const {node, root} of view.parts) {
      if (node.body.kind !== 'light') continue
      const light = root.children.find(c => c instanceof T.SpotLight || c instanceof T.PointLight)
      if (!(light instanceof T.SpotLight || light instanceof T.PointLight)) continue
      // Apply the same shadow calculation to the before/after version of an
      // existing light. Otherwise dimming it could appear to *add* an occluder.
      const shadow = light.shadow, camera = shadow.camera
      const previous = {cast:light.castShadow, near:camera.near, far:camera.far,
        normalBias:shadow.normalBias, bias:shadow.bias}
      light.castShadow = light.intensity > 0
      camera.near = Math.max(.005, Math.min(.05, node.body.distance / 128))
      camera.far = node.body.distance
      camera.updateProjectionMatrix()
      shadow.normalBias = Math.min(.012, node.body.distance / 1024)
      shadow.bias = -.00008
      undo.push(() => {
        light.castShadow = previous.cast
        camera.near = previous.near
        camera.far = previous.far
        camera.updateProjectionMatrix()
        shadow.normalBias = previous.normalBias
        shadow.bias = previous.bias
      })
      const record = mountRecord(node.note)
      if (record) {
        // Three SpotLight starts at (0,1,0). The world node already positions
        // its housing, target and mounting bracket. Leaving that constructor
        // offset puts the emitter a metre behind the lens, often above a roof.
        const originalPosition = light.position.clone()
        light.position.set(0,0,0)
        undo.push(() => light.position.copy(originalPosition))
        undo.push(equipment(root, record))
        const box = view.boxes.get(node.id)
        if (box) {
          const original = box.clone()
          box.setFromObject(root)
          undo.push(() => box.copy(original))
        }
      }
    }
    const restore = () => {
      undo.forEach(fn => fn())
      installed.delete(view)
      view.dispose = originalDispose
    }
    installed.set(view, restore)
    view.dispose = () => {restore(); originalDispose()}
  }
  const draw = () => {
    if (viewport.active && !installed.has(viewport.active)) prepare(viewport.active)
    originalDraw.call(viewport)
  }
  viewport.draw = draw
  if (viewport.active) draw()
  return {
    dispose() {
      if (viewport.draw === draw) viewport.draw = originalDraw
      for (const restore of installed.values()) restore()
    }
  }
}
