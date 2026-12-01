import { useEffect, useState, type FormEvent } from 'react'
import { normalizeUrl, UserFacingError } from '@linkdeck/shared'
import { Icon } from '@linkdeck/ui/icon'
import { Modal } from '@linkdeck/ui/modal'
import { TagInput } from './TagInput'
import { readAiSettings, suggestTags } from './ai-tags/ai-tags'
import type { BookmarkDraft, Tag } from './types'

type Props = {
  mode: 'create' | 'edit'
  initial: BookmarkDraft
  tabId?: number
  tags: Tag[]
  onClose: () => void
  onSave: (draft: BookmarkDraft) => Promise<void>
  onRequestDelete?: () => void
}

export function BookmarkFormModal({ mode, initial, tabId, tags, onClose, onSave, onRequestDelete }: Props) {
  const [draft, setDraft] = useState(initial)
  const [formError, setFormError] = useState('')
  const [saving, setSaving] = useState(false)
  const [request, setRequest] = useState(mode === 'create' && initial.url ? { url: initial.url, title: initial.title, tagNames: tags.map((tag) => tag.name) } : undefined)
  const [suggestions, setSuggestions] = useState<string[]>([])
  const [removed, setRemoved] = useState<string[]>([])
  const [generating, setGenerating] = useState(false)
  const [aiError, setAiError] = useState('')

  useEffect(() => {
    if (!request) return
    const controller = new AbortController()
    async function generate(page: { url: string; title: string; tagNames: string[] }) {
      const settings = await readAiSettings()
      if (!settings?.enabled || controller.signal.aborted) return
      setGenerating(true)
      let description = ''
      if (tabId !== undefined && page.url === initial.url) {
        const result = await chrome.scripting.executeScript({
          target: { tabId },
          args: [page.url],
          func: (expectedUrl) => location.href === expectedUrl
            ? (document.querySelector<HTMLMetaElement>('meta[name="description" i]')?.content.trim() ||
              document.querySelector<HTMLMetaElement>('meta[property="og:description" i]')?.content.trim() || '').slice(0, 1000)
            : '',
        }).catch(() => [])
        description = result[0]?.result ?? ''
      }
      const names = await suggestTags(settings, page.title, page.url, description, page.tagNames, controller.signal)
      if (!controller.signal.aborted) setSuggestions(names)
    }
    void generate(request).catch((error) => {
      if (!controller.signal.aborted) setAiError(error instanceof UserFacingError ? error.message : '生成失败，请检查模型配置或网络。')
    }).finally(() => { if (!controller.signal.aborted) setGenerating(false) })
    return () => controller.abort()
  }, [request, tabId, initial.url])

  const selected = { tagIds: [...draft.tagIds], newTagNames: [...draft.newTagNames] }
  for (const name of suggestions) {
    const key = name.toLocaleLowerCase()
    if (removed.includes(key)) continue
    const existing = tags.find((tag) => tag.name.toLocaleLowerCase() === key)
    if (existing) {
      if (!selected.tagIds.includes(existing.id)) selected.tagIds.push(existing.id)
    } else if (!selected.newTagNames.some((value) => value.toLocaleLowerCase() === key)) {
      selected.newTagNames.push(name)
    }
  }

  function updateTags(next: typeof selected) {
    const removedIds = selected.tagIds.filter((id) => !next.tagIds.includes(id))
    const removedNames = selected.newTagNames.filter((name) => !next.newTagNames.includes(name))
    setRemoved([...removed, ...tags.filter((tag) => removedIds.includes(tag.id)).map((tag) => tag.name.toLocaleLowerCase()), ...removedNames.map((name) => name.toLocaleLowerCase())])
    // 只把用户主动选择的标签记入草稿，换网址时可以单独清除 AI 建议。
    setDraft({ ...draft,
      tagIds: next.tagIds.filter((id) => draft.tagIds.includes(id) || !selected.tagIds.includes(id)),
      newTagNames: next.newTagNames.filter((name) => draft.newTagNames.includes(name) || !selected.newTagNames.includes(name)),
    })
  }

  function startGeneration() {
    if (mode !== 'create' || !draft.url.trim()) return
    let url: string
    try { url = normalizeUrl(draft.url) } catch { return }
    if (request?.url === url && !aiError) return
    setAiError('')
    setRequest({ title: draft.title, url, tagNames: tags.map((tag) => tag.name) })
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setSaving(true)
    setFormError('')
    setRequest(undefined)
    setGenerating(false)
    try {
      await onSave({ ...draft, ...selected })
      onClose()
    } catch (error) {
      setFormError(error instanceof Error ? error.message : '保存失败，请重试。')
    } finally { setSaving(false) }
  }

  return <Modal title={mode === 'create' ? '添加网站' : '编辑网站'} onClose={onClose}>
    <form className="form" onSubmit={(event) => void submit(event)}>
      <div className="form__body">
        <label className="field"><span>网站名称</span><input value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} placeholder="留空时使用域名" maxLength={80} autoFocus /></label>
        <label className="field"><span>网址</span><input type="text" inputMode="url" value={draft.url} onBlur={startGeneration} onChange={(e) => {
          setDraft({ ...draft, url: e.target.value })
          setRequest(undefined)
          setSuggestions([])
          setRemoved([])
          setGenerating(false)
          setAiError('')
        }} placeholder="https://example.com" maxLength={2048} required /></label>
        <div className="field"><span>标签</span><TagInput tags={tags} value={selected} onChange={updateTags} />
          {generating && <small role="status">正在生成标签…</small>}
          {aiError && <div role="status">{aiError} <button type="button" className="button button--quiet" onClick={startGeneration}>重试</button></div>}
        </div>
        {formError && <p className="form__error">{formError}</p>}
      </div>
      <footer className="form__footer">
        {onRequestDelete ? <button className="button button--danger" type="button" onClick={onRequestDelete}><Icon name="trash" size={16} />删除</button> : <span />}
        <div className="form__actions"><button className="button button--quiet" type="button" onClick={onClose}>取消</button><button className="button button--ink" type="submit" disabled={saving}>{saving ? '保存中…' : mode === 'create' ? '添加网站' : '保存修改'}</button></div>
      </footer>
    </form>
  </Modal>
}
