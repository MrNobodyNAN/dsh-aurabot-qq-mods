// 百炼语音设置面板：读 local/tts.config.json 的真实配置，就地改、能试听、能发到 QQ。
// 面板脚本返回一个组件函数。
const { useState, useEffect, useCallback } = React

const inp = 'ab-input'

function Hint({ children }) {
  return h('div', { className: 'ab-note ab-small', style: { marginTop: -4, marginBottom: 8, opacity: 0.75 } }, children)
}

function Line({ label, hint, children }) {
  return h(ui.Row, { label, hint }, children)
}

return function TtsConsole({ toast }) {
  const [st, setSt] = useState(null)
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState('')
  const [form, setForm] = useState({})
  const [dirty, setDirty] = useState(false)
  const [text, setText] = useState('那我先撤了啊，明天再战。')
  const [audio, setAudio] = useState(null)
  const [voices, setVoices] = useState(null)
  const [files, setFiles] = useState(null)

  const load = useCallback(async (refreshForm = true) => {
    try {
      const r = await call('/get')
      if (!r || r.ok === false) throw new Error((r && r.message) || '读不到配置')
      setSt(r)
      setErr('')
      if (!refreshForm) return
      const c = r.config || {}
      const f = c.filters || {}
      setForm({
        baseUrl: c.baseUrl || 'https://dashscope.aliyuncs.com',
        apiKey: '',
        model: c.model || '',
        voice: c.voice || '',
        speechRate: c.speechRate == null ? 1 : c.speechRate,
        sampleRate: c.sampleRate == null ? 24000 : c.sampleRate,
        maxCharsPerSegment: c.maxCharsPerSegment == null ? 300 : c.maxCharsPerSegment,
        instruction: c.instruction || '',
        seed: c.seed == null ? '' : c.seed,
        filtersEnabled: f.enabled === false ? false : true,
        preset: f.preset || 'medium',
        tailPad: f.tailPad == null ? 0 : f.tailPad,
        ffmpeg: f.ffmpeg || '',
      })
      setDirty(false)
    } catch (e) {
      setErr(String(e.message || e))
    }
  }, [])

  useEffect(() => {
    load()
  }, [load])

  const up = (k, v) => {
    setDirty(true)
    setForm((old) => ({ ...old, [k]: v }))
  }

  async function installScript() {
    setBusy('install')
    try {
      const r = await call('/install', { update: st.scriptState === 'updatable' })
      toast(r.message, r.ok ? 'ok' : 'err')
      await load(false)
    } catch (e) {
      toast(String(e.message || e), 'err')
    } finally {
      setBusy('')
    }
  }

  async function saveAll() {
    setBusy('save')
    try {
      const patch = {
        baseUrl: String(form.baseUrl || '').trim(),
        apiKey: String(form.apiKey || '').trim(),
        model: String(form.model || '').trim(),
        voice: String(form.voice || '').trim(),
        speechRate: Number(form.speechRate) || 1,
        sampleRate: Number(form.sampleRate) || 24000,
        maxCharsPerSegment: Number(form.maxCharsPerSegment) || 300,
        instruction: form.instruction,
        filters: {
          enabled: Boolean(form.filtersEnabled),
          preset: form.preset,
          tailPad: Number(form.tailPad) || 0,
          ffmpeg: String(form.ffmpeg || '').trim(),
        },
      }
      if (String(form.seed).trim() !== '') patch.seed = Number(form.seed)
      const r = await call('/set', { patch })
      toast(r.message || (r.ok ? '存好了' : '没存上'), r.ok === false ? 'err' : 'ok')
      if (r.ok !== false) {
        setAudio(null)
        await load()
      }
    } catch (e) {
      toast('保存出错：' + String(e.message || e), 'err')
    } finally {
      setBusy('')
    }
  }

  async function doTest() {
    setBusy('test')
    setAudio(null)
    try {
      const r = await call('/test', { text })
      if (r.ok === false) {
        toast(r.message || '合成失败', 'err')
        return
      }
      setAudio(r)
      toast('合成了 ' + (r.seconds ? r.seconds.toFixed(1) + ' 秒' : '') + '（' + Math.round((r.bytes || 0) / 1024) + ' KB）', 'ok')
    } catch (e) {
      toast('试听出错：' + String(e.message || e), 'err')
    } finally {
      setBusy('')
    }
  }

  async function doSend() {
    setBusy('send')
    try {
      const r = await call('/send', { text })
      toast(r.message || (r.ok ? '发了' : '没发出去'), r.ok === false ? 'err' : 'ok')
    } catch (e) {
      toast('发送出错：' + String(e.message || e), 'err')
    } finally {
      setBusy('')
    }
  }

  async function doVoices() {
    setBusy('voices')
    try {
      const r = await call('/voices')
      if (r.ok === false) toast(r.message || '查不到音色', 'err')
      setVoices(r)
      if (r.ok) toast('查到 ' + (r.list || []).length + ' 个音色', 'ok')
    } catch (e) {
      toast('查音色出错：' + String(e.message || e), 'err')
    } finally {
      setBusy('')
    }
  }

  async function doFiles() {
    setBusy('files')
    try {
      setFiles(await call('/files'))
    } catch (e) {
      toast(String(e.message || e), 'err')
    } finally {
      setBusy('')
    }
  }

  if (err) return h(ui.Card, { title: '百炼语音设置' }, h('div', { className: 'ab-note err' }, err))
  if (!st) return h(ui.Card, { title: '百炼语音设置' }, h('div', { className: 'ab-muted' }, '读配置中…'))

  const c = st.config || {}
  const canTest = st.ttsActive && c.apiKeySet && !dirty && !busy && text.trim()

  const voiceRows = (voices && voices.list ? voices.list : []).map((v, i) => {
    const isCur = v.voice === voices.current
    const tail = isCur
      ? h('span', { className: 'ab-small', style: { color: '#4ade80' } }, '当前')
      : h(ui.Btn, { small: true, onClick: () => { up('voice', v.voice); toast('保存百炼设置后生效', 'ok') } }, '用这个')
    return h(
      'div',
      { key: i, style: { display: 'flex', gap: 8, padding: '3px 0', fontSize: 12, alignItems: 'center' } },
      h('span', { style: { flex: 1, wordBreak: 'break-all', opacity: isCur ? 1 : 0.72 } }, v.voice + (v.name ? ' · ' + v.name : '')),
      v.status ? h('span', { className: 'ab-muted ab-small' }, v.status) : null,
      tail,
    )
  })

  const voicesBox = voices
    ? h(
        'div',
        { style: { marginTop: 10 } },
        voices.ok === false
          ? h('div', { className: 'ab-note err' }, voices.message)
          : h(
              'div',
              null,
              h('div', { className: 'ab-small ab-muted', style: { marginBottom: 6 } }, (voices.list || []).length + ' 个音色，当前用的是 ' + (voices.current || '（默认）')),
              h('div', { style: { maxHeight: 180, overflow: 'auto' } }, voiceRows),
            ),
      )
    : null

  const apiCard = h(
    ui.Card,
    { title: '百炼语音接口' },
    st.scriptState === 'missing' || st.scriptState === 'updatable'
      ? h('div', { className: 'ab-note ab-flex' }, st.ttsScript ? '本地语音脚本有更新。' : '尚未安装百炼语音脚本。', h(ui.Btn, { small: true, disabled: Boolean(busy), onClick: installScript }, st.ttsScript ? '更新脚本' : '安装脚本'))
      : st.scriptState === 'custom' ? h('div', { className: 'ab-note' }, '本机使用自定义语音脚本，其参数支持范围以脚本为准。') : null,
    st.ttsScript && !st.ttsActive ? h('div', { className: 'ab-note' }, '请在「本地接口」页开启语音合成。') : null,
    h(Line, { label: '服务地址', hint: '填百炼业务空间的域名' }, h('input', { className: inp, value: form.baseUrl, 'aria-label': '服务地址', placeholder: 'https://xxx.cn-beijing.maas.aliyuncs.com', onChange: (e) => up('baseUrl', e.target.value) })),
    h(Line, { label: 'API Key', hint: '保存在本机；留空保留已有密钥' }, h('input', { className: inp, type: 'password', value: form.apiKey, placeholder: c.apiKeySet ? '已配置（不修改请留空）' : '填写百炼 API Key', onChange: (e) => up('apiKey', e.target.value) })),
    h(Line, { label: '模型' }, h('input', { className: inp, value: form.model, 'aria-label': '模型', placeholder: 'qwen-audio-3.1-tts-flash', onChange: (e) => up('model', e.target.value) })),
    h(Line, { label: '音色', hint: '填写与模型匹配的音色 ID' }, h('input', { className: inp, value: form.voice, 'aria-label': '音色', placeholder: form.model === c.model ? c.defaultVoice : '', onChange: (e) => up('voice', e.target.value) })),
    h(
      'div',
      { style: { display: 'flex', gap: 8, marginTop: 10, flexWrap: 'wrap', alignItems: 'center' } },
      h(ui.Btn, { small: true, disabled: Boolean(busy) || !c.apiKeySet, onClick: doVoices }, busy === 'voices' ? '查询中…' : '查询已保存账号的音色'),
    ),
    voicesBox,
  )

  const sayCard = h(
    ui.Card,
    { title: '语速与语气' },
    h(Line, { label: '语速', hint: '1 为原速，范围 0.5–2' },
      h('input', { className: inp, 'aria-label': '语速', type: 'number', step: '0.01', min: '0.5', max: '2', value: form.speechRate, onChange: (e) => up('speechRate', e.target.value) })),
    h(
      'div',
      { style: { padding: '8px 0 0' } },
      h('label', { htmlFor: 'qwen-tts-instruction', style: { display: 'block', fontSize: 13, marginBottom: 4 } }, '基础语气'),
      h('textarea', { id: 'qwen-tts-instruction', className: 'ab-textarea', rows: 3, value: form.instruction, style: { width: '100%', boxSizing: 'border-box' }, onChange: (e) => up('instruction', e.target.value) }),
      h(Hint, null, '写一句对话风格。单句可在开头加【困】等情绪标签。'),
    ),
  )

  const fxCard = h(
    ui.Card,
    { title: '高级设置' },
    h('details', { className: 'ab-pool' },
      h('summary', null, '采样率、分段与音频处理'),
      h(Line, { label: '合成种子' },
        h('input', { className: inp, type: 'number', min: '0', max: '65535', value: form.seed, onChange: (e) => up('seed', e.target.value) })),
      h(Line, { label: '分段上限', hint: '50–300 字，优先按句末标点切分' },
        h('input', { className: inp, type: 'number', min: '50', max: '300', value: form.maxCharsPerSegment, onChange: (e) => up('maxCharsPerSegment', e.target.value) })),
      h(Line, { label: '采样率' }, h(ui.Select, {
        ariaLabel: '采样率', value: String(form.sampleRate), onChange: (v) => up('sampleRate', Number(v)),
        options: [8000, 12000, 16000, 22050, 24000, 44100, 48000].map((v) => ({ value: String(v), label: `${v} Hz` })),
      })),
      h('h4', null, 'WAV 音频处理（ffmpeg）'),
      h(Line, { label: '音频处理' }, h(ui.Switch, { label: '音频处理', on: Boolean(form.filtersEnabled), onChange: (v) => up('filtersEnabled', v) })),
      h(Line, { label: '处理强度' }, h(ui.Select, {
        ariaLabel: '处理强度', value: form.preset, onChange: (v) => up('preset', v),
        options: [
          { value: 'light', label: 'light（轻）' },
          { value: 'medium', label: 'medium（中）' },
          { value: 'strong', label: 'strong（重）' },
        ],
      })),
      h(Line, { label: '结尾留白', hint: '单位为秒' },
        h('input', { className: inp, type: 'number', step: '0.05', min: '0', max: '2', value: form.tailPad, onChange: (e) => up('tailPad', e.target.value) })),
      h(Line, { label: 'ffmpeg 路径', hint: '留空自动查找' },
        h('input', { className: inp, value: form.ffmpeg, onChange: (e) => up('ffmpeg', e.target.value) }))),
  )

  const playBox = audio
    ? h(
        'div',
        { style: { marginTop: 12 } },
        h('audio', { controls: true, style: { width: '100%' }, src: 'data:' + audio.mime + ';base64,' + audio.data }),
        h('div', { className: 'ab-muted ab-small', style: { marginTop: 4 } }, (audio.seconds ? audio.seconds.toFixed(2) + ' 秒 · ' : '') + Math.round((audio.bytes || 0) / 1024) + ' KB'),
      )
    : null

  const fileRows = (files && files.files ? files.files : []).map((f, i) =>
    h('div', { key: i, className: 'ab-small ab-muted', style: { padding: '2px 0' } }, new Date(f.at).toLocaleString('zh-CN') + ' · ' + Math.round(f.size / 1024) + ' KB · ' + f.name),
  )

  const testCard = h(
    ui.Card,
    { title: '试听', desc: '使用已保存的配置合成。也可以单独发到主人 QQ。' },
    h('textarea', { className: 'ab-textarea', 'aria-label': '试听文本', maxLength: 200, rows: 3, value: text, style: { width: '100%', boxSizing: 'border-box' }, onChange: (e) => { setText(e.target.value); setAudio(null) } }),
    h(
      'div',
      { style: { display: 'flex', gap: 8, marginTop: 10, flexWrap: 'wrap', alignItems: 'center' } },
      h(ui.Btn, { kind: 'primary', small: true, disabled: !canTest, onClick: doTest }, busy === 'test' ? '合成中…' : '合成试听'),
      h(ui.Btn, { small: true, disabled: !canTest, onClick: doSend }, busy === 'send' ? '发送中…' : '发到主人 QQ'),
      dirty ? h('span', { className: 'ab-small ab-muted' }, '保存百炼设置后可试听。') : null,
    ),
    playBox,
    h(
      'div',
      { style: { marginTop: 12, display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' } },
      h(ui.Btn, { small: true, disabled: busy === 'files', onClick: doFiles }, '看最近的成品'),
      files ? h('span', { className: 'ab-muted ab-small' }, (files.files || []).length + ' 个') : null,
    ),
    files ? h('div', { style: { marginTop: 6, maxHeight: 140, overflow: 'auto' } }, fileRows) : null,
  )

  return h('div', { className: 'ab-grid' }, apiCard, sayCard, fxCard,
    h('div', { className: 'ab-flex' }, h(ui.Btn, { kind: 'primary', disabled: !dirty || Boolean(busy), onClick: saveAll }, busy === 'save' ? '保存中…' : '保存百炼设置')),
    testCard)
}
