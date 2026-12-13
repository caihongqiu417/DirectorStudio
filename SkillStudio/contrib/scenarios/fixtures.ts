import { graphOf, reviseGraph } from '../../sdk/board.js'
import { actorAt, createSkill, emptyProject, pt, Session, type Project } from '../../sdk/document.js'
import type { GraphEdge } from '../../sdk/graph.js'
import { buildSequence } from '../../sdk/kit.js'
import type { Entity, Skill } from '../../sdk/model.js'
import type { Runtime } from '../../sdk/runtime.js'

export function pulse(id: string, overrides: Partial<Skill> = {}): Skill {
  return {
    ...createSkill(id, id), pattern: 'field', path: 'line', target: 'self',
    count: 1, release: 0.5, recovery: 0.5, interval: 0, effect: 'none',
    area: 1, cooldown: 0, ...overrides,
  }
}

export function edge(from: string, to: string, when: GraphEdge['when'] = 'release',
  passive = true, wait = 0): GraphEdge {
  return { from, to, when, passive, wait }
}

export function edited(skills: Skill[], edges: GraphEdge[] = [],
  actors = [actorAt(31, 'astral', 0, 0, 0), actorAt(7, 'ranger', 1, 1, 0)]): Project {
  const session = new Session(emptyProject())
  const project = { ...session.accepted, actors, skills, aim: pt(6, 0) }
  session.propose(reviseGraph(project, edges, Object.fromEntries(skills.map((s, i) =>
    [s.id, { x: i * 220, y: 50 }]))))
  session.accept()
  return session.accepted
}

export function sockets(s: Skill, actors: Entity[]) {
  const caster = actors[0]
  const xOffset = { left: -0.25, right: 0.25, center: 0 }[s.hand]
  return Array.from({ length: s.count }, (_, i) => ({
    x: caster.pos.x + i * s.interval * caster.velocity.x + xOffset,
    y: caster.pos.y + caster.height * 0.6,
    z: caster.pos.z + i * s.interval * caster.velocity.z,
  }))
}

export function playback(runtime: Runtime, p: Project) {
  return buildSequence(runtime, p.skills, p.skills[0].id, p.actors, (s, _start, actors) =>
    ({ origins: sockets(s, actors), aim: p.aim }), graphOf(p).edges)
}
