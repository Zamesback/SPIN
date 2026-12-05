import { useState } from 'react'
import { AI_PRESETS, getAiConfig, pingAi, setAiConfig } from './ai'

export default function AiSettings({
  onClose,
  onToast,
  setAiOnSaved,
}: {
  onClose: () => void
  onToast: (t: string) => void
  setAiOnSaved: (on: boolean) => void
}) {
  const saved = getAiConfig()
  const [baseUrl, setBaseUrl] = useState(saved?.baseUrl ?? AI_PRESETS[0].baseUrl)
  const [model, setModel] = useState(saved?.model ?? AI_PRESETS[0].model)
  const [apiKey, setApiKey] = useState(saved?.apiKey ?? '')
  const [headers, setHeaders] = useState<Record<string, string>>(
    saved?.headers ?? AI_PRESETS[0].headers ?? {},
  )
  const [busy, setBusy] = useState(false)

  const save = () => {
    if (!baseUrl.trim() || !model.trim()) {
      onToast('接口地址和模型名都要填')
      return
    }
    setAiConfig({
      baseUrl: baseUrl.trim(),
      model: model.trim(),
      apiKey: apiKey.trim(),
      headers,
    })
    onToast(apiKey.trim() ? 'AI 已接上' : '已保存（没填 Key，AI 功能不会出现）')
    setAiOnSaved(true)
    onClose()
  }

  const [testResult, setTestResult] = useState<string | null>(null)

  const test = async () => {
    setBusy(true)
    setTestResult(null)
    setAiConfig({
      baseUrl: baseUrl.trim(),
      model: model.trim(),
      apiKey: apiKey.trim(),
      headers,
    })
    try {
      const r = await pingAi()
      setTestResult('✅ 连通：' + r)
    } catch (err) {
      const m = (err as Error).message
      /* 401 是最常见的一种，直接说人话 */
      setTestResult(
        m.includes('401')
          ? '❌ 401：Key 不对。Key 长度 ' +
            apiKey.trim().length +
            '（OpenCode 的是 51 位）—— 重新复制一次'
          : '❌ ' + m,
      )
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <div className="menu-veil" style={{ zIndex: 2200 }} onClick={onClose} />
      <div className="ai-panel">
        <div className="ap-head">接入 AI</div>
        <p className="ap-note">
          浏览器直连，没有中转服务器。<b>Key 只存在这台机器的浏览器里</b>，
          不会发给除了你填的这个接口以外的任何地方。
        </p>
        <div className="ap-presets">
          {AI_PRESETS.map((p) => (
            <button
              key={p.name}
              className={
                'ap-preset' +
                (baseUrl === p.baseUrl && model === p.model ? ' on' : '')
              }
              onClick={() => {
                setBaseUrl(p.baseUrl)
                setModel(p.model)
                setHeaders(p.headers ?? {})
              }}
            >
              {p.name}
            </button>
          ))}
        </div>
        <label className="ap-field">
          <span>接口地址</span>
          <input value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)} />
        </label>
        <label className="ap-field">
          <span>模型</span>
          <input value={model} onChange={(e) => setModel(e.target.value)} />
        </label>
        <label className="ap-field">
          <span>
            API Key
            {apiKey.trim() && (
              <em className="ap-keyhint">
                {' '}
                长度 {apiKey.trim().length} · {apiKey.slice(0, 4)}…{apiKey.slice(-4)}
              </em>
            )}
          </span>
          <input
            type="password"
            value={apiKey}
            placeholder="sk-…"
            onChange={(e) => setApiKey(e.target.value)}
          />
        </label>
        <div className="ap-actions">
          <button className="ap-ghost" onClick={test} disabled={busy || !apiKey.trim()}>
            {busy ? '测试中…' : '测试连接'}
          </button>
          <button
            className="ap-ghost"
            onClick={() => {
              setAiConfig(null)
              setAiOnSaved(false)
              onToast('AI 已关闭 —— 黑板回到纯手工视图')
              onClose()
            }}
          >
            关闭 AI
          </button>
          <button className="ap-save" onClick={save}>
            保存
          </button>
        </div>
        {testResult && <p className="ap-test">{testResult}</p>}
      </div>
    </>
  )
}
