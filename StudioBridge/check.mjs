// 每个模块内依次检查和测试，模块之间与联调测试并行。
import { execFile } from 'node:child_process'
import { readFileSync, readdirSync } from 'node:fs'
import { join, relative } from 'node:path'
import { promisify } from 'node:util'

const execute = promisify(execFile)
const root = join(import.meta.dirname, '..')
// 仅将固定的 npm 命令交给 Windows 命令解释器，路径通过 cwd 传递。
const npm = process.platform === 'win32'
  ? [process.env.ComSpec || 'cmd.exe', '/d', '/c', 'npm.cmd']
  : ['npm']

async function run(label, cwd, [bin, ...args], { env = process.env, summary = false } = {}) {
  const start = performance.now()
  let failed = false
  try {
    const { stdout } = await execute(bin, args, { cwd, env, windowsHide: true, maxBuffer: 16 * 1024 * 1024 })
    if (summary) console.log(stdout.trim().split('\n').slice(-8).join('\n'))
  } catch (error) {
    failed = true
    process.exitCode = 1
    console.error(`\n[${label}] ${cwd}> ${[bin, ...args].join(' ')}\n` +
      ([error.stdout, error.stderr].filter(Boolean).join('\n') || error.message))
  }
  const seconds = ((performance.now() - start) / 1000).toFixed(1)
  console.log(`[${failed ? 'FAIL' : 'PASS'}] ${label}  ${seconds}s`)
}

async function nestedMapTests() {
  const cwd = join(root, 'MapStudio')
  const dir = join(cwd, 'tests')
  const packTest = join('tests', 'packs', 'pack.test.ts')
  // npm test 已跑顶层文件。只纳入 tests 内嵌套的标准测试，排除录制和构建脚本。
  const files = readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter(file => file.isFile() && file.parentPath !== dir && /\.test\.(ts|mjs)$/.test(file.name))
    .map(file => relative(cwd, join(file.parentPath, file.name)))
    .filter(file => file !== packTest).sort()
  if (!files.length) throw Error('未找到地图子目录测试')
  const env = { ...process.env, TSX_DISABLE_CACHE: '1' }
  delete env.PLAY_REVIEW // 只做断言，避免覆盖已有矩阵报告
  await run(`MapStudio nested (${files.length} files)`, cwd, [
    process.execPath, '--import', 'tsx', '--test', '--test-concurrency=2', ...files,
  ], { env, summary: true })
  // 素材测试只读调用方指定的清单和模型，不自动查找或生成素材。
  if (env.PACK_OUTPUT) {
    await run('MapStudio packs', cwd, [process.execPath, '--import', 'tsx', '--test', packTest], { env, summary: true })
  } else {
    console.warn(`[SKIP] ${packTest} 未配置 PACK_OUTPUT。完整验收请将该变量设为含 manifest.json 和 GLB 的素材目录后重跑，见 MapStudio/tools/packs/HANDOFF.md`)
  }
}

async function check(name) {
  const cwd = join(root, name)
  const { scripts } = JSON.parse(readFileSync(join(cwd, 'package.json'), 'utf8'))
  if (scripts.check) await run(`${name} check`, cwd, [...npm, 'run', 'check'])
  await run(`${name} test`, cwd, [...npm, 'run', 'test'])
  if (name === 'MapStudio') await nestedMapTests()
}

if (process.argv[2] === '--nested') {
  await nestedMapTests()
} else {
  const tests = readdirSync(import.meta.dirname)
    .filter(file => file.endsWith('.test.mts'))
    .map(file => join(import.meta.dirname, file))
  if (!tests.length) throw Error('StudioBridge 下没有 *.test.mts 联调测试')

  await Promise.all([
    ...['SkillStudio', 'NpcSandbox', 'MapStudio'].map(check),
    run('StudioBridge test', join(root, 'SkillStudio'), [process.execPath, '--import', 'tsx', '--test', ...tests]),
  ])
}
