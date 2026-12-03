import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import moduleDef from '../index.mjs'
import { prepare, resolveConfig } from '../lib/tts.mjs'

test('install never overwrites existing script; saved key is not returned', async () => {
  const root = mkdtempSync(join(process.cwd(), 'qwen-test-'))
  try {
    const data = join(root, 'modules-data', 'qwen-tts'); mkdirSync(data, { recursive: true })
    const routes = {}
    moduleDef.setup({ dataDir: () => data, route: (p, fn) => { routes[p] = fn }, core: { http: { body: async r => r.body } } })
    const request = { method: 'POST', body: {} }
    assert.equal((await routes['/install'](request)).ok, true)
    assert.equal((await routes['/get']()).scriptState, 'current')
    const local = join(root, 'local'); const script = join(local, 'tts.mjs')
    writeFileSync(script, 'existing script')
    assert.equal((await routes['/install'](request)).ok, false)
    assert.equal((await routes['/install']({ ...request, body: { update: true } })).ok, false)
    assert.equal(readFileSync(script, 'utf8'), 'existing script')
    await routes['/set']({ body: { patch: { apiKey: 'fake-key-123456' } } })
    const state = await routes['/get']()
    assert.equal(state.config.apiKeySet, true)
    assert.ok(!JSON.stringify(state).includes('fake-key-123456'))
    await routes['/set']({ body: { patch: { apiKey: '' } } })
    assert.equal(JSON.parse(readFileSync(join(local, 'tts.config.json'), 'utf8')).apiKey, 'fake-key-123456')
  } finally { rmSync(root, { recursive: true, force: true }) }
})

test('tone labels add expression while keeping ordinary pacing and the configured speed', () => {
  const config = resolveConfig({ speechRate: 0.9, instruction: '自然聊天。' })
  const plain = prepare('今天先聊到这里。', config)
  const tagged = prepare('【困】今天先聊到这里。', config)
  assert.equal(tagged.text, plain.text)
  assert.equal(plain.instruction, '自然聊天。')
  assert.equal(tagged.instruction, '自然聊天。声音稍轻，带一点困意。保持日常说话的节奏和清晰度。')
  assert.equal(config.speechRate, 0.9)
  assert.equal(config.voice, 'longanhuan_v3.1')
  assert.equal(resolveConfig({ speechRate: 3 }).speechRate, 2)
  assert.equal(resolveConfig({ speechRate: 0.3 }).speechRate, 0.5)
})

test('preview handles current local script results and the actual audio type', async () => {
  const root = mkdtempSync(join(process.cwd(), 'qwen-test-'))
  try {
    const data = join(root, 'modules-data', 'qwen-tts')
    mkdirSync(data, { recursive: true })
    const routes = {}
    const mp3 = join(root, 'preview.mp3')
    writeFileSync(mp3, 'ID3')
    moduleDef.setup({
      dataDir: () => data,
      route: (path, fn) => { routes[path] = fn },
      core: { http: { body: async r => r.body }, local: { active: () => true, call: async () => ({ file: mp3 }) } },
    })
    const response = await routes['/test']({ body: { text: '试听' } })
    assert.equal(response.ok, true)
    assert.equal(response.mime, 'audio/mpeg')
    assert.equal(response.seconds, null)
  } finally { rmSync(root, { recursive: true, force: true }) }
})

test('long MP3 configuration requests WAV segments and keeps the full audio', async (t) => {
  const root = mkdtempSync(join(process.cwd(), 'qwen-test-'))
  try {
    const data = join(root, 'modules-data', 'qwen-tts')
    mkdirSync(data, { recursive: true })
    const routes = {}
    moduleDef.setup({ dataDir: () => data, route: (p, fn) => { routes[p] = fn }, core: { http: { body: async r => r.body } } })
    await routes['/install']({ method: 'POST', body: {} })
    await routes['/set']({ body: { patch: {
      apiKey: 'fake-key', format: 'mp3', maxCharsPerSegment: 50, filters: { enabled: false },
      hotFix: { pronunciation: { 啊: 'a5' } },
    } } })
    const requestInputs = []
    const wav = Buffer.alloc(1244)
    Buffer.from('524946460000000057415645666d74201000000001000100c05d000080bb0000020010006461746100000000', 'hex').copy(wav)
    wav.writeUInt32LE(wav.length - 8, 4)
    wav.writeUInt32LE(wav.length - 44, 40)
    t.mock.method(globalThis, 'fetch', async (_url, opts) => {
      if (opts.method === 'POST') {
        requestInputs.push(JSON.parse(opts.body).input)
        return Response.json({ output: { audio: { url: 'https://example.com/audio' } } })
      }
      return new Response(wav)
    })
    const { default: tts } = await import(pathToFileURL(join(root, 'local', 'tts.mjs')))
    const file = await tts({ text: '我先讲一小段。'.repeat(10), outDir: root })
    assert.ok(file.endsWith('.wav'))
    assert.equal(requestInputs.length, 2)
    assert.ok(requestInputs.every(input => input.format === 'wav'))
    assert.deepEqual(requestInputs[0].hot_fix.pronunciation, [{ 啊: 'a5' }])
    assert.equal(readFileSync(file).length, 2444)
  } finally { rmSync(root, { recursive: true, force: true }) }
})
