// 百炼语音设置：把 local/tts.config.json 里正在用的真实参数搬到面板「语音」页。
//
// 为什么要有这个模块：语音现在由 local/tts.mjs 这个本地脚本接管，内置「语音」页只认
// voice.engine 那一套（edge-tts / CosyVoice / GPT-SoVITS），看不到百炼的真实参数，
// 于是面板上显示的跟实际在跑的对不上。这里直接读那份配置，原样呈现、就地改、能试听。
import { createHash, randomUUID } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync, readdirSync, statSync, mkdirSync, copyFileSync, constants, renameSync, rmSync } from 'node:fs'
import { join, dirname, extname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { resolveConfig } from './lib/tts.mjs'

const ID = 'qwen-tts'
const V1_SCRIPT_HASH = '44c93d2a38b35d3c6bf64982e7fbefeb56b04f0aa851a2700e78232e07e22240'
const scriptHash = (file) => createHash('sha256').update(readFileSync(file, 'utf8').replace(/\r\n/g, '\n')).digest('hex')

/** 不进面板的键（敏感） */
const SECRET = ['apiKey']

const maskKey = (k) => {
  const s = String(k || '')
  return s ? '已配置' : ''
}

const isObj = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v)

function deepMerge(base, over) {
  const out = { ...(isObj(base) ? base : {}) }
  for (const [k, v] of Object.entries(isObj(over) ? over : {})) {
    out[k] = isObj(v) && isObj(out[k]) ? deepMerge(out[k], v) : v
  }
  return out
}

/** 人话摘要，面板顶部那张表用 */
function summarize(c) {
  c = resolveConfig(c)
  const f = c.filters || {}
  return [
    { k: '走的哪家', v: '阿里云百炼 DashScope（本地脚本接管）' },
    { k: '域名', v: c.baseUrl || '（空）' },
    { k: 'API Key', v: c.apiKey ? `已配置（${String(c.apiKey).length} 位）` : '❌ 没有' },
    { k: '模型', v: c.model || '（空）' },
    { k: '音色', v: c.voice || '（请填写对应模型的音色）' },
    { k: '输出', v: `${c.format || 'wav'} · ${c.sampleRate || 24000} Hz` },
    { k: '语速', v: String(c.speechRate ?? 1) },
    { k: '语气基底 instruction', v: c.instruction || '（无）' },
    { k: 'seed', v: c.seed == null ? '（未设）' : String(c.seed) },
    { k: '分段上限', v: `${c.maxCharsPerSegment || 300} 字` },
    { k: '缓存', v: c.cache === false ? '关' : '开' },
    { k: '音频层', v: f.enabled === false ? '关（发原声）' : `开 · ${f.preset || 'medium'} · 结尾留白 ${f.tailPad ?? 0} 秒` },
    { k: 'ffmpeg', v: f.ffmpeg || '自动找' },
  ]
}

export default {
  id: ID,
  name: '百炼语音设置',
  version: '1.0.1',
  api: 1,
  description: '看、改、试听 local/tts.mjs 正在用的百炼语音参数',
  tab: 'voice',
  panel: 'panel.js',

  setup(api) {
    // modules-data/<id> → plugins-data/aurabot → local
    const localDir = join(api.dataDir(), '..', '..', 'local')
    const configPath = join(localDir, 'tts.config.json')
    const script = join(localDir, 'tts.mjs')
    const bundled = join(api.dir || dirname(fileURLToPath(import.meta.url)), 'lib', 'tts.mjs')
    const scriptState = () => {
      if (!existsSync(script)) return 'missing'
      const installed = scriptHash(script)
      if (installed === scriptHash(bundled)) return 'current'
      return installed === V1_SCRIPT_HASH ? 'updatable' : 'custom'
    }

    const read = () => {
      if (!existsSync(configPath)) return {}
      try {
        return JSON.parse(readFileSync(configPath, 'utf8').replace(/^\uFEFF/, ''))
      } catch {
        return {}
      }
    }

    const clientConfig = (c) => {
      const out = {}
      for (const [k, v] of Object.entries(resolveConfig(c))) out[k] = SECRET.includes(k) ? maskKey(v) : v
      out.defaultVoice = resolveConfig({ model: c.model }).voice
      out.voice = String(c.voice || '').trim()
      out.apiKeySet = Boolean(c.apiKey)
      return out
    }

    // 只更新未经修改的旧版，保留自定义脚本。
    api.route('/install', async (req) => {
      if (req?.method !== 'POST') return { ok: false, message: '需要 POST 请求' }
      try {
        const { update } = (await api.core.http.body(req)) || {}
        mkdirSync(localDir, { recursive: true })
        if (update === true) {
          if (scriptState() !== 'updatable') return { ok: false, message: '现有脚本不是可更新的旧版' }
          const staged = join(localDir, `tts-${randomUUID()}.tmp`)
          try {
            copyFileSync(bundled, staged, constants.COPYFILE_EXCL)
            renameSync(staged, script)
          } finally { rmSync(staged, { force: true }) }
          return { ok: true, message: '脚本已更新，下一条语音将使用新版' }
        }
        copyFileSync(bundled, script, constants.COPYFILE_EXCL)
        return { ok: true, message: '脚本已安装，请在本地接口页开启语音' }
      } catch (error) { return { ok: false, message: error.code === 'EEXIST' ? '已有本地语音脚本，请先自行备份和移走，不会自动覆盖' : '安装脚本失败：' + error.message } }
    })
    api.route('/get', async () => {
      const c = read()
      return {
        ok: true,
        path: configPath,
        exists: existsSync(configPath),
        config: clientConfig(c),
        summary: summarize(c),
        ttsScript: existsSync(script),
        scriptState: scriptState(),
        ttsActive: Boolean(api.core.local?.active?.('tts')),
        updatedAt: existsSync(configPath) ? statSync(configPath).mtimeMs : 0,
      }
    })

    api.route('/set', async (req) => {
      const body = (await api.core.http.body(req)) || {}
      const patch = isObj(body.patch) ? body.patch : {}
      const cur = read()
      const clean = JSON.parse(JSON.stringify(patch))
      if ('apiKey' in clean && !String(clean.apiKey || '').trim()) delete clean.apiKey
      for (const k of ['speechRate', 'sampleRate', 'maxCharsPerSegment', 'timeoutMs', 'retries', 'seed']) {
        if (k in clean && clean[k] !== '' && clean[k] !== null) {
          const n = Number(clean[k])
          if (Number.isFinite(n)) clean[k] = n
          else delete clean[k]
        }
      }
      if (isObj(clean.filters)) {
        if ('tailPad' in clean.filters) {
          const n = Number(clean.filters.tailPad)
          clean.filters.tailPad = Number.isFinite(n) ? Math.max(0, Math.min(2, n)) : 0
        }
        if ('enabled' in clean.filters) clean.filters.enabled = Boolean(clean.filters.enabled)
      }
      const next = deepMerge(cur, clean)
      try {
        mkdirSync(localDir, { recursive: true })
        writeFileSync(configPath, JSON.stringify(next, null, 2) + '\n', 'utf8')
      } catch (error) {
        return { ok: false, message: `写配置失败：${error.message}` }
      }
      return { ok: true, message: '配置已保存', config: clientConfig(next), summary: summarize(next) }
    })

    async function synthesize(local, text) {
      const result = await local.call('tts', { text })
      const file = typeof result === 'string' ? result : result?.file || result?.output
      if (typeof file !== 'string' || !existsSync(file)) throw new Error('脚本跑完了但没返回文件')
      return file
    }

    // 试听：返回实际音频格式供浏览器播放。
    api.route('/test', async (req) => {
      const body = (await api.core.http.body(req)) || {}
      const text = String(body.text || '那我先撤了啊，明天再战。').slice(0, 200)
      const local = api.core.local
      if (!local?.active?.('tts')) return { ok: false, message: '本地 tts.mjs 没启用，或文件不在 local 目录' }
      try {
        const file = await synthesize(local, text)
        const buf = readFileSync(file)
        const isWav = buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WAVE'
        const mime = isWav ? 'audio/wav' : buf.toString('ascii', 0, 4) === 'OggS' ? 'audio/ogg' : extname(file).toLowerCase() === '.mp3' ? 'audio/mpeg' : ''
        if (!mime) return { ok: false, message: '浏览器无法试听此格式，请使用 WAV 或 MP3' }
        return { ok: true, mime, data: buf.toString('base64'), bytes: buf.length, seconds: isWav ? wavSeconds(buf) : null }
      } catch (error) {
        return { ok: false, message: String(error?.message || error) }
      }
    })

    // 发到 QQ：试听满意了就发到主人私聊
    api.route('/send', async (req) => {
      const body = (await api.core.http.body(req)) || {}
      const text = String(body.text || '那我先撤了啊，明天再战。').slice(0, 200)
      const cfg = api.config()
      const local = api.core.local
      if (!local?.active?.('tts')) return { ok: false, message: '本地 tts.mjs 没启用，或文件不在 local 目录' }
      if (!cfg.ownerQQ) return { ok: false, message: '请先在 Aurabot 配置主人 QQ' }
      if (cfg.dryRun || !cfg.enabled) return { ok: false, message: '请打开 Aurabot 总开关并退出试运行后发送' }
      try {
        const file = await synthesize(local, text)
        const sent = await api.sendVoiceFile('private:' + cfg.ownerQQ, file, '面板试听')
        if (!sent) return { ok: false, message: '这条语音未发送，请检查 Aurabot 的发送状态' }
        return { ok: true, message: '发到 QQ 了' }
      } catch (error) {
        return { ok: false, message: String(error?.message || error) }
      }
    })

    // 问百炼要音色列表，方便确认现在用的是哪一个
    api.route('/voices', async () => {
      const c = resolveConfig(read())
      if (!c.apiKey) return { ok: false, message: '还没填 API Key' }
      try {
        const r = await fetch(`${c.baseUrl}/api/v1/services/audio/tts/customization`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', authorization: `Bearer ${c.apiKey}` },
          body: JSON.stringify({ model: 'voice-enrollment', input: { action: 'list_voice' } }),
          signal: AbortSignal.timeout(20000),
        })
        const j = await r.json().catch(() => ({}))
        if (!r.ok) return { ok: false, message: `查音色失败（HTTP ${r.status}）` }
        const arr = j?.output?.voice_list || j?.data?.voice_list || []
        return {
          ok: true,
          current: c.voice || '',
          list: arr
            .map((x) => ({ voice: x.voice_id || x.voice || '', name: x.voice_name || x.name || '', status: x.status || '' }))
            .filter((x) => x.voice),
        }
      } catch (error) {
        return { ok: false, message: `查音色出错：${error.message}` }
      }
    })

    api.route('/files', async () => {
      const outDir = join(localDir, 'out')
      let files = []
      try {
        files = readdirSync(outDir)
          .filter((f) => /\.(wav|mp3)$/i.test(f))
          .map((f) => {
            const st = statSync(join(outDir, f))
            return { name: f, at: st.mtimeMs, size: st.size }
          })
          .sort((a, b) => b.at - a.at)
          .slice(0, 12)
      } catch {}
      return { ok: true, dir: outDir, files }
    })

    return { configPath, read }
  },
}

/** WAV 时长：百炼返回的 data 块长度字段是假的（0x7fffffxx），按实际文件长度算。 */
function wavSeconds(buf) {
  try {
    if (buf.toString('ascii', 0, 4) !== 'RIFF') return 0
    let off = 12
    let rate = 24000
    let ch = 1
    let bits = 16
    let dataLen = 0
    while (off + 8 <= buf.length) {
      const id = buf.toString('ascii', off, off + 4)
      const sz = buf.readUInt32LE(off + 4)
      if (id === 'fmt ') {
        ch = buf.readUInt16LE(off + 10)
        rate = buf.readUInt32LE(off + 12)
        bits = buf.readUInt16LE(off + 22)
      } else if (id === 'data') {
        dataLen = Math.min(sz, buf.length - off - 8)
        break
      }
      if (sz <= 0) break
      off += 8 + sz + (sz & 1)
    }
    return dataLen / (rate * ch * (bits / 8))
  } catch {
    return 0
  }
}
