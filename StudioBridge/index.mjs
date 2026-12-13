// 在宿主侧组合三个独立 SDK。输入来自已确认的工程，运行时站位不写回角色模板。
function byId(items, label) {
  const result = new Map()
  for (const item of items) {
    if (result.has(item.id)) throw Error(label + '编号重复 ' + item.id)
    result.set(item.id, item)
  }
  return result
}

/** markers 取自 readExchange().markers，或用下方函数从导航图提取。 */
export function navigationMarkers(graph) {
  return Array.from(graph.markers, ([id, index]) => ({id, translation: graph.vertices[index]}))
}

/** bindings 每项为 {actorId, entityId, markerId}。编号和放置顺序相互独立。 */
export function bindActors(actors, markers, bindings) {
  const templates = byId(actors, '实体')
  const points = byId(markers, '地图标记')
  const entities = new Map()
  const owners = new Map()
  for (const {actorId, entityId, markerId} of bindings) {
    const actor = templates.get(entityId)
    const xyz = points.get(markerId)?.translation
    if (!actor) throw Error('缺少技能实体 ' + entityId)
    if (!Array.isArray(xyz) || xyz.length !== 3 || !xyz.every(Number.isFinite))
      throw Error('地图标记缺失或坐标无效 ' + markerId)
    if (typeof actorId !== 'string' || !actorId || entities.has(actorId) || owners.has(entityId))
      throw Error('演员绑定无效或重复 ' + actorId + ' / ' + entityId)
    const [x, y, z] = xyz
    entities.set(actorId, {...structuredClone(actor), pos: {x, y, z}})
    owners.set(entityId, actorId)
  }
  return {entities, owners}
}

// 保留旧版单发接入。新工程的连发、动作裁切和变速由星织 SDK 统一计算。
function singleAction(skill) {
  if (skill.animation || (skill.count > 1 && skill.interval > 0))
    throw Error('请传入星织 SDK 的 actionDuration 计算动作时长')
  return skill.release + skill.recovery
}

function duration(skill, actionDuration) {
  const seconds = actionDuration(skill)
  if (!Number.isFinite(seconds) || seconds < .2 || seconds > 15)
    throw Error('技能动作超出沙盒可排演的 0.2 至 15 秒范围 ' + skill.id)
  return seconds
}

/** 将技能动作占用时间交给沙盒排镜。飞行、尾迹和状态可以延续到下一镜。 */
export function skillSchedule(skills, actionDuration = singleAction) {
  const ids = [...byId(skills, '技能').keys()]
  const skillSeconds = Object.fromEntries(skills.map(s => [s.id, duration(s, actionDuration)]))
  return {skills: ids, skillSeconds}
}

/**
 * 可直接传给 new Stage(track)，也可由宿主逐个转发同名回调。
 * releasePose 在排入动作时提供首次出手那一刻的世界坐标快照。
 * 每帧用 sample(stage.frame) 读取结果。接触是累计快照，不能逐帧重复派发。
 */
export function createSkillTrack({skills, graph, actors, runtime, timeline, releasePose,
  actionDuration = singleAction, buildSequence}) {
  const project = structuredClone({skills, graph})
  const library = byId(project.skills, '技能')
  if (!buildSequence && (graph || skills.some(s => s.link)))
    throw Error('请传入星织 SDK 的 buildSequence 播放技能组合')
  let take
  const casts = []
  function clear() {
    take = undefined
    casts.length = 0
  }
  return {
    start(next) {
      clear()
      for (const {id} of next.cast) {
        if (!actors.entities.has(id)) throw Error('演员未绑定 ' + id)
      }
      for (const cue of next.cues) {
        if (cue.action !== 'skill') continue
        const skill = library.get(cue.skill)
        if (!skill) throw Error('技能未绑定 ' + cue.skill)
        // 与沙盒编排时的浮点容差一致，0.8 + 0.9 秒在 30 fps 下正好 51 帧。
        const frames = duration(skill, actionDuration) * next.fps
        if (cue.frames < frames - Number.EPSILON * frames * 2)
          throw Error('镜头短于技能动作，请重新编排 ' + cue.skill)
      }
      take = next
    },
    cue(cue) {
      if (cue.action !== 'skill') return
      const skill = library.get(cue.skill)
      // 仅当前演员表可参与选取。晚到时也按原起势帧计算，避免把迟到量加两次。
      const ids = [cue.actor, ...take.cast.map(a => a.id).filter(id => id !== cue.actor)]
      const entities = ids.map(id => structuredClone(actors.entities.get(id)))
      const targetIndex = ids.indexOf(cue.target)
      const bind = (node, start, snapshot, passive) => {
        const target = snapshot[targetIndex]
        const behavior = project.graph?.behaviors?.[node.id]
        const releaseSeconds = cue.frame / take.fps + start + (behavior ? 0 : node.release)
        const {origin, origins, aim = target.pos} = releasePose({
          cue, skill: node, releaseSeconds, entities: snapshot, target, passive, behavior
        })
        return structuredClone({origins: origins ?? (origin ? [origin] : []), aim})
      }
      // 使用工作台同一套求解器。连线由实际接触、落空等事件驱动，不能按时间猜。
      if (buildSequence) {
        const sequence = buildSequence(runtime, project.skills, skill.id, entities, bind,
          project.graph?.edges, project.graph?.behaviors)
        casts.push({cue, span: sequence.span, sample: sequence.sample})
      } else {
        const {origins: [origin], aim} = bind(skill, 0, entities, false)
        const {span} = timeline(skill, entities, aim, origin)
        casts.push({cue, span, sample: t => runtime.sample(skill, entities, t, origin, aim)})
      }
    },
    sample(frame) {
      if (!take) return []
      const result = []
      for (const {cue, span, sample} of casts) {
        const time = (frame - cue.frame) / take.fps
        if (time < 0 || time >= span) continue
        result.push({cue, time, state: sample(time)})
      }
      return result
    },
    stop: clear,
    finish: clear
  }
}
