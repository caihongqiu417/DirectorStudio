import {TemporalWorker} from '../stream/worker.mjs'
import {fileURLToPath} from 'node:url'
import {existsSync} from 'node:fs'
import {join} from 'node:path'

/** Drop-in /api/frame backend. Uses the original JSON transport and lifecycle.
 * The faster binary preview uses service.py instead, never both at once. */
export class FastTemporalWorker extends TemporalWorker {
  constructor(home,python,fallback){
    super(home,python,fallback)
    this.script=fileURLToPath(new URL('./pipe.py',import.meta.url))
    this.enabled=!!(this.enabled&&process.env.MAP_DIST&&
      existsSync(join(process.env.MAP_DIST,'preview.dll')))
  }
}
