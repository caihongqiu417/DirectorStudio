// Standalone Node client. No browser, renderer, model or local server.
import { createInterface } from 'node:readline'
import { pathToFileURL } from 'node:url'
import { blank, Session, compile, buildNavigation, replayWalk } from '@director-studio/world-sdk'

// This example tests only the centre line of the proposed road. A rejection
// says nothing about other ways around the obstacle across open ground.
export function tryRoad(world) {
  if (!world.nodes.some(n => n.id === 'road')) return { status: '尚未铺路' }
  const site = compile(world)
  const markers = [{ id: 'a', path: 'road', t: 0 }, { id: 'b', path: 'road', t: 1 }]
  const graph = buildNavigation(site, { worldId: world.id, markers }, { mode: 'paths' })
  const route = graph.route('a', 'b')
  if (!route) return { status: '中线不通', reason: graph.rejections[0] }
  const result = replayWalk(site, route)
  // Allow 1 cm numerical discrepancy for this simple, level path.
  const passed = result.maxError !== undefined && result.maxError <= 0.01
  return { status: passed ? '试走通过' : '试走未通过', metres: route.length, ...result }
}

// A host can replace review() with its own UI. Only an explicit true commits
// the displayed snapshot. Neither the proposal nor its compiled data is saved.
export async function demo(review) {
  const session = new Session(blank('街道试走'))
  async function choose(proposal) {
    const before = session.world
    const accept = await review({ proposal, before, current: tryRoad(before), next: tryRoad(proposal.world) })
    if (accept === true) session.approve(proposal.id)
    else session.discard(proposal.id)
  }

  await choose(session.propose([{ op: 'insert', node: {
    id: 'road', name: '步行道',
    body: { kind: 'path', use: 'road', points: [[-6, 0], [6, 0]], width: 3 },
  } }], '铺设 12 米步行道'))
  if (!session.world.nodes.length) return session

  await choose(session.propose([{ op: 'insert', node: {
    id: 'stone', name: '路障', position: [0, 0, 0],
    body: { kind: 'shape', shape: 'box', width: 1, height: 2, depth: 3 },
  } }], '在路中放置路障'))
  await choose(session.propose([{ op: 'lock', id: 'road', value: true }], '锁定步行道'))
  // If locking was declined, undo refers to the last accepted edit.
  await choose(session.undo())
  return session
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const input = createInterface({ input: process.stdin, crlfDelay: Infinity })
  const lines = input[Symbol.asyncIterator]()
  function summary(world, trial) {
    const road = world.nodes.find(n => n.id === 'road')
    if (!road) return trial.status
    const message = trial.reason
      ? '阻挡物 ' + trial.reason.blocker
      : trial.skipped ?? `${trial.metres.toFixed(2)} 米，最大偏差 ${trial.maxError.toFixed(3)} 米`
    return [road.locked ? '已锁定' : '可编辑', trial.status, message].join(' · ')
  }
  try {
    const session = await demo(async ({ proposal, before, current, next }) => {
      const label = proposal.mode === 'undo' ? '撤销「' + proposal.label + '」' : proposal.label
      console.log('\n' + label, proposal.diff)
      console.log('当前', summary(before, current), '\n预览', summary(proposal.world, next))
      process.stdout.write('输入 y 确认，其他输入放弃 > ')
      return (await lines.next()).value?.trim().toLowerCase() === 'y'
    })
    console.log('\n已确认的版本', session.revision, session.world.nodes.map(n => ({ id: n.id, locked: n.locked })))
    console.log(summary(session.world, tryRoad(session.world)))
  } finally {
    input.close()
  }
}
