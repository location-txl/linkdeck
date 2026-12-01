import { useEffect, useState } from 'react'
import { AI_SETTINGS_KEY, modelEndpoint, readAiSettings, type AiTagSettings } from './ai-tags'

export function AiTagSettingsPanel() {
  const [draft, setDraft] = useState<AiTagSettings>({ enabled: false, baseUrl: '', model: '', apiKey: '' })
  const [busy, setBusy] = useState(true)
  const [message, setMessage] = useState('')
  useEffect(() => {
    void readAiSettings().then((value) => { if (value) setDraft(value) })
      .catch(() => setMessage('无法读取 AI 标签设置。')).finally(() => setBusy(false))
  }, [])

  function edit(changes: Partial<AiTagSettings>) {
    setMessage('')
    setDraft({ ...draft, ...changes })
  }

  async function save() {
    setBusy(true)
    setMessage('')
    try {
      const settings = { ...draft, baseUrl: draft.baseUrl.trim(), model: draft.model.trim(), apiKey: draft.apiKey.trim() }
      if (settings.enabled) {
        if (!settings.baseUrl || !settings.model) throw new Error('请填写接口基础地址和模型名。')
        const { origin } = modelEndpoint(settings.baseUrl)
        if (!await chrome.permissions.request({ origins: [origin] })) throw new Error('需要接口域名权限才能生成标签。')
      }
      await chrome.storage.local.set({ [AI_SETTINGS_KEY]: settings })
      setMessage('AI 标签设置已保存。')
    } catch (error) {
      setMessage(error instanceof TypeError ? '请输入有效的接口基础地址。' : error instanceof Error ? error.message : '保存失败。')
    } finally { setBusy(false) }
  }

  return <fieldset className="settings__section" disabled={busy}>
    <legend>AI 标签</legend>
    <label className="settings__option"><input type="checkbox" checked={draft.enabled} onChange={(e) => edit({ enabled: e.target.checked })} /><span>收藏时自动生成标签</span></label>
    {draft.enabled && <>
      <p>将标题、网址（仅域名和路径）、当前页摘要和已有标签名发送给你配置的模型。API Key 仅保存在本机。</p>
      <label className="field"><span>接口基础地址</span><input placeholder="https://api.example.com/v1" value={draft.baseUrl} onChange={(e) => edit({ baseUrl: e.target.value })} /></label>
      <label className="field"><span>模型名</span><input value={draft.model} onChange={(e) => edit({ model: e.target.value })} /></label>
      <label className="field"><span>API Key</span><input type="password" autoComplete="off" value={draft.apiKey} onChange={(e) => edit({ apiKey: e.target.value })} /></label>
    </>}
    <button type="button" className="button button--quiet" onClick={() => void save()}>保存 AI 设置</button>
    {message && <small role="status">{message}</small>}
  </fieldset>
}
