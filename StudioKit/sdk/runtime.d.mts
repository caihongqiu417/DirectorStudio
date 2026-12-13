import type {Runtime} from './skill/sdk/runtime.js'
export declare function loadSkillWasm(url?: URL): Promise<Uint8Array<ArrayBuffer>>
export declare function loadSkillRuntime(url?: URL): Promise<Runtime>
