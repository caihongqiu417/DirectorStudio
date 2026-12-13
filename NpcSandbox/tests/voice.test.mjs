import { test } from 'node:test';
import assert from 'node:assert/strict';
import { synthesize } from '../providers/voice.mjs';

test('空行保留索引，错误输入与预先取消不启动合成器', async () => {
  assert.deepEqual(await synthesize([]), []);
  assert.deepEqual(await synthesize([{ text: '  ', voice: 0 }]), [Buffer.alloc(0)]);
  await assert.rejects(synthesize([{ text: '你好', voice: -1 }]), TypeError);
  await assert.rejects(synthesize([{ text: '你好', voice: 0 }], { signal: AbortSignal.abort() }),
    { name: 'AbortError' });
});

const windows = { skip: process.platform !== 'win32' };
test('Windows 中文台词批量返回 24 kHz 裸 PCM', windows, async t => {
  const text = '你好，我们的世界。';
  const batch = await synthesize([{ text, voice: 0 }, { text: '', voice: 1 }, { text, voice: 1 },
    { text: '“你好”\n$() <你好> & 一起走吧。', voice: 2, action: 'react' }]);
  assert.equal(batch.length, 4);
  assert.deepEqual(batch[1], Buffer.alloc(0));
  for (const pcm of [batch[0], batch[2], batch[3]]) {
    assert.ok(Buffer.isBuffer(pcm));
    assert.notEqual(pcm.toString('ascii', 0, 4), 'RIFF');
    assert.equal(pcm.length % 2, 0);
    assert.ok(pcm.length > 48_000 * 0.2);
    const samples = new Int16Array(pcm.buffer, pcm.byteOffset, pcm.length / 2);
    assert.ok(samples.some(x => Math.abs(x) > 400));
    assert.ok(samples.findIndex(x => Math.abs(x) >= 64) <= 960);
    assert.ok(samples.length - 1 - samples.findLastIndex(x => Math.abs(x) >= 64) <= 2880);
  }
  t.diagnostic(`同句两位演员时长 ${batch[0].length / 48000}s / ${batch[2].length / 48000}s`);
});

test('打断合成会终止后台进程', windows, async () => {
  const controller = new AbortController();
  const pending = synthesize([{ text: '可以停了', voice: 0 }], { signal: controller.signal });
  controller.abort();
  await assert.rejects(pending, { name: 'AbortError' });
});
