import {execFile} from 'node:child_process'
import {readFile} from 'node:fs/promises'
import {fileURLToPath} from 'node:url'
import {isAbsolute} from 'node:path'

const script = fileURLToPath(new URL('./qwen-voice.py', import.meta.url))
const settings = new URL('../.local/voice.json', import.meta.url)
export const speakers=Object.freeze(['Vivian','Dylan','Serena','Uncle_Fu'])

// 所有台词通过标准输入传给同一进程。只从本机配置选择 Python 和模型，剧本不含任何可执行路径。
function run(config, lines, signal, onMetrics) {
  const {python, model, device='cuda:0'} = config
  if (!isAbsolute(python) || !isAbsolute(model) || !/^(cpu|cuda:\d+)$/.test(device))
    throw new Error('请在 .local/voice.json 指定 python、model 的绝对路径和 device')
  return new Promise((resolve, reject) => {
    const abort = () => child.stdin?.destroy()
    const child = execFile(python, ['-I', '-B', '-X', 'utf8', script, model, device],
      {windowsHide:true, signal, encoding:'buffer', maxBuffer:Math.max(4_000_000, lines.length * 1_920_004)},
      (error, stdout, stderr) => {
        signal?.removeEventListener('abort', abort)
        if (error) {
          if (error.name === 'AbortError') return reject(error)
          const detail = stderr.toString().trim().split(/\r?\n/).at(-1)
          return reject(new Error('本机 Qwen 配音失败，' + (detail || error.code)))
        }
        try {
          const report = stderr.toString().split(/\r?\n/).find(s => s.startsWith('npc-voice '))
          if (report) onMetrics?.(JSON.parse(report.slice(10)))
          resolve(stdout)
        } catch (err) { reject(err) }
      })
    if (!child.stdin) return
    // Windows venv 可能以启动器创建真正的 Python 子进程。保持管道开放，取消时让合成进程自行退出。
    signal?.addEventListener('abort', abort, {once:true})
    child.stdin.on('error', err => { if (err.code !== 'EPIPE') reject(err) })
    child.stdin.write(JSON.stringify(lines) + '\n')
  })
}

/** 可选本地模型，仅使用 CustomVoice 预置声线。按原顺序返回 24kHz 16 位小端单声道 PCM。 */
export async function synthesize(lines, {signal, onMetrics} = {}) {
  signal?.throwIfAborted()
  const batch = []
  const result = lines.map(({voice, text}, index) => {
    if (!Number.isSafeInteger(voice) || voice < 0 || typeof text !== 'string' || text.length > 120)
      throw new TypeError('需要非负演员序号和最多 120 字的台词')
    if (text.trim()) batch.push({index, text, speaker:speakers[voice % speakers.length]})
    return Buffer.alloc(0)
  })
  if (!batch.length) return result
  const config = JSON.parse(await readFile(settings, {encoding:'utf8', signal}))
  signal?.throwIfAborted()
  const output = await run(config, batch, signal, onMetrics)
  signal?.throwIfAborted()
  let offset = 0
  for (const {index} of batch) {
    const bytes = output.readUInt32LE(offset)
    offset += 4
    if (!bytes || bytes % 2 || bytes > 1_920_000 || offset + bytes > output.length)
      throw new Error('Qwen 配音长度不合法')
    result[index] = output.subarray(offset, offset + bytes)
    offset += bytes
  }
  if (offset !== output.length) throw new Error('语音条数与台词不符')
  return result
}
