export type ModuleId = 'map' | 'npc' | 'physics' | 'skill'
export declare const moduleIds: readonly ModuleId[]
export interface DirectorProject {
  format: 'director-studio/project@1'
  title: string
  fps: number
  active: ModuleId
  timeline?: Uint8Array
  environment?: Uint8Array
  modules: Partial<Record<ModuleId, Uint8Array>>
}
export type ProjectChanges = Partial<Omit<DirectorProject, 'modules'>> & {
  modules?: Partial<Record<ModuleId, Uint8Array | null>>
}
export declare function createProject(options?: ProjectChanges): DirectorProject
export declare function previewProject(before: DirectorProject, changes: ProjectChanges): DirectorProject
export declare function writeProject(project: DirectorProject): Uint8Array<ArrayBuffer>
export declare function readProject(bytes: Uint8Array): DirectorProject
