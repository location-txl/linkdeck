import { useState, type FormEvent } from 'react'
import { Modal } from '@linkdeck/ui/modal'
import { normalizeCustomSearchEngine } from './preferences'
import type { CustomSearchEngine } from './types'

type SearchEngineModalProps = {
  engines: CustomSearchEngine[]
  onSave: (engine: CustomSearchEngine) => Promise<void>
  onRemove: (id: CustomSearchEngine['id']) => Promise<void>
  onClose: () => void
}

export function SearchEngineModal({ engines, onSave, onRemove, onClose }: SearchEngineModalProps) {
  const [editing, setEditing] = useState<CustomSearchEngine>()
  const [label, setLabel] = useState('')
  const [urlTemplate, setUrlTemplate] = useState('')
  const [error, setError] = useState<string>()
  const [pending, setPending] = useState(false)

  const edit = (engine?: CustomSearchEngine) => {
    setEditing(engine)
    setLabel(engine?.label ?? '')
    setUrlTemplate(engine?.urlTemplate ?? '')
    setError(undefined)
  }

  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (pending) return
    if (editing && !engines.some(({ id }) => id === editing.id)) {
      setError('此引擎已删除。取消编辑后可重新添加。')
      return
    }
    const engine = normalizeCustomSearchEngine({
      id: editing?.id ?? `custom:${crypto.randomUUID()}`,
      label,
      urlTemplate,
    })
    if (!engine) {
      setError(!label.trim() ? '请输入引擎名称。' : '请输入包含 %s 的 HTTP 或 HTTPS 搜索网址。')
      return
    }
    setPending(true)
    setError(undefined)
    try {
      await onSave(engine)
      edit()
    } catch {
      setError('无法保存搜索引擎，请重试。')
    } finally {
      setPending(false)
    }
  }

  const remove = async (id: CustomSearchEngine['id']) => {
    setPending(true)
    setError(undefined)
    try {
      await onRemove(id)
      if (editing?.id === id) edit()
    } catch {
      setError('无法删除搜索引擎，请重试。')
    } finally {
      setPending(false)
    }
  }

  return (
    <Modal title="管理自定义搜索引擎" onClose={() => { if (!pending) onClose() }} size="wide">
      <form onSubmit={(event) => void save(event)}>
        <div className="form__body">
          {engines.length > 0 && (
            <ul className="custom-engines">
              {engines.map((engine) => (
                <li key={engine.id}>
                  <span title={engine.urlTemplate}>{engine.label}</span>
                  <button className="button" type="button" aria-label={`编辑 ${engine.label}`} disabled={pending} onClick={() => edit(engine)}>编辑</button>
                  <button className="button" type="button" aria-label={`删除 ${engine.label}`} disabled={pending} onClick={() => void remove(engine.id)}>删除</button>
                </li>
              ))}
            </ul>
          )}
          <label className="field">
            <span>引擎名称</span>
            <input value={label} onChange={(event) => setLabel(event.target.value)} disabled={pending} autoFocus required />
          </label>
          <label className="field">
            <span>搜索网址</span>
            <input
              type="url"
              value={urlTemplate}
              onChange={(event) => setUrlTemplate(event.target.value)}
              placeholder="https://example.com/search?q=%s"
              disabled={pending}
              required
            />
          </label>
          <p className="custom-engines__hint">用 %s 代替网址中的搜索词。</p>
          {error && <p className="form__error" role="alert">{error}</p>}
        </div>
        <footer className="form__footer form__footer--end">
          {editing && <button className="button" type="button" disabled={pending} onClick={() => edit()}>取消编辑</button>}
          <button className="button button--ink" type="submit" disabled={pending}>{editing ? '保存修改' : '添加引擎'}</button>
        </footer>
      </form>
    </Modal>
  )
}
