export interface CoverageMatrix {
  date: string
  region: string
  rules: Record<string, {status: string; evidence: string}>
  heroes: {id:number; hero:string; url:string; skills:{slot:number; skill:string; cues:Record<string,string>}[]}[]
}

/** Return independent requirements. Unknown skill slots use null. */
export function* requirements(matrix: CoverageMatrix) {
  for (const hero of matrix.heroes) {
    for (const skill of hero.skills.length ? hero.skills : [null]) {
      const tags = Object.keys(skill?.cues ?? {})
      for (const tag of tags.length ? tags : [null]) {
        yield {id:hero.id, hero:hero.hero, slot:skill?.slot ?? null, skill:skill?.skill ?? null,
          tag, status:tag ? matrix.rules[tag].status : '未知', url:hero.url}
      }
    }
  }
}
