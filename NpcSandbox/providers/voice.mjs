import { spawn } from 'node:child_process';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(new URL('./voice-winrt.ps1', import.meta.url));
const sampleRate = 24_000;

// 一场戏共用一次 Windows 语音进程。台词只走标准输入，永远按纯文本合成。
function speak(lines, signal) {
  return new Promise((resolve, reject) => {
    const exe = join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    const child = spawn(exe, ['-NoProfile', '-NonInteractive', '-File', script],
      { windowsHide: true, signal });
    const audio = [], errors = [];
    let inputError;
    child.on('error', reject);
    child.stdout.on('data', data => audio.push(data));
    child.stderr.on('data', data => errors.push(data));
    child.stdin.on('error', error => { inputError = error; });
    child.on('close', code => {
      if (code !== 0) reject(new Error(Buffer.concat(errors).toString().trim() || `WinRT exit ${code}`));
      else if (inputError) reject(inputError);
      else resolve(Buffer.concat(audio));
    });
    child.stdin.end(JSON.stringify(lines));
  });
}

// WinRT 会在句尾添加较长静音。保留开头 40 ms 和句尾 120 ms，句中停顿保持原样。
function trimPause(pcm) {
  let start = 0, end = pcm.length;
  while (start < end && Math.abs(pcm.readInt16LE(start)) < 64) start += 2;
  if (start === end) return pcm;
  while (Math.abs(pcm.readInt16LE(end - 2)) < 64) end -= 2;
  return pcm.subarray(Math.max(0, start - sampleRate * 2 * 0.04), end + sampleRate * 2 * 0.12);
}

// WinRT 在这台机器输出 16 kHz。按 WAV 实际采样率转换，保留原时长和音高。
function convertWave(wav) {
  if (wav.toString('ascii', 0, 4) !== 'RIFF' || wav.toString('ascii', 8, 12) !== 'WAVE')
    throw new Error('WinRT 没有返回 WAV 音频');
  let rate;
  for (let offset = 12; offset + 8 <= wav.length;) {
    const tag = wav.toString('ascii', offset, offset + 4);
    const size = wav.readUInt32LE(offset + 4);
    const start = offset + 8;
    if (start + size > wav.length) throw new Error('WinRT 音频不完整');
    if (tag === 'fmt ') {
      if (size < 16 || wav.readUInt16LE(start) !== 1 || wav.readUInt16LE(start + 2) !== 1 ||
          wav.readUInt16LE(start + 14) !== 16) throw new Error('需要单声道 16 位 PCM');
      rate = wav.readUInt32LE(start + 4);
    }
    if (tag === 'data' && rate && size % 2 === 0) {
      const pcm = wav.subarray(start, start + size);
      if (rate === sampleRate) return Buffer.from(pcm);
      const out = Buffer.allocUnsafe(Math.round((size / 2) * sampleRate / rate) * 2);
      for (let i = 0; i < out.length / 2; i++) {
        const pos = i * rate / sampleRate;
        const k = Math.floor(pos);
        const a = pcm.readInt16LE(k * 2);
        const b = pcm.readInt16LE(Math.min(k * 2 + 2, size - 2));
        out.writeInt16LE(Math.round(a + (b - a) * (pos - k)), i * 2);
      }
      return out;
    }
    offset = start + size + size % 2;
  }
  throw new Error('找不到有效的 PCM 音频');
}

// 合成时调整语调，保留中文声调与句中停顿。动作是可选提示，单独传入台词也可用。
function prosody(text, action) {
  const hesitant = /…|\.{3}/u.test(text);
  const question = /[?？]/u.test(text);
  const emphatic = /[!！]/u.test(text);
  let rate = 1, pitch = 1;
  switch (action) {
    case 'react': rate = 1.06; pitch = 1.07; break;
    case 'skill': rate = 1.08; pitch = 1.02; break;
    case 'guard': rate = 1.07; pitch = 0.97; break;
    case 'retreat': rate = 1.04; pitch = 1.03; break;
    case 'listen': rate = 0.97; pitch = 0.98; break;
  }
  if (hesitant) { rate -= 0.06; pitch -= 0.02; }
  if (question) pitch += 0.025;
  if (emphatic) { rate += 0.04; pitch += 0.015; }
  return { rate, pitch };
}

/** 按输入顺序返回裸 PCM，每秒 24000 个有符号 16 位小端单声道样本。voice 是从 0 开始的演员序号。 */
export async function synthesize(lines, { signal } = {}) {
  signal?.throwIfAborted();
  const pending = [];
  const result = lines.map(({ text, voice, action }, index) => {
    if (typeof text !== 'string' || !Number.isSafeInteger(voice) || voice < 0)
      throw new TypeError('每句需要文本 text 和非负整数 voice');
    if (text.trim()) pending.push({ text, voice, index, ...prosody(text, action) });
    return Buffer.alloc(0);
  });
  if (!pending.length) return result;
  if (process.platform !== 'win32') throw new Error('本地中文语音需要 Windows 和 zh-CN 语音包');
  const batch = await speak(pending, signal);
  signal?.throwIfAborted();
  let offset = 0;
  for (const { index } of pending) {
    const size = batch.readUInt32LE(offset);
    offset += 4;
    if (offset + size > batch.length) throw new Error('语音数据被截断');
    result[index] = trimPause(convertWave(batch.subarray(offset, offset + size)));
    offset += size;
  }
  if (offset !== batch.length) throw new Error('语音条数与台词不符');
  return result;
}
