import { readFile } from 'node:fs/promises'
import { runScenarios, scenarioIds } from './index.js'

const bytes = await readFile('public/runtime.wasm')
const ids = process.argv.slice(2)
const report = await runScenarios(bytes, ids.length ? ids : scenarioIds)
console.log(JSON.stringify(report, null, 2))
process.exitCode = report.summary.failed ? 1 : 0
