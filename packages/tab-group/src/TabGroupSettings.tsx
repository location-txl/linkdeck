import { subscribeLocalSetting } from '@linkdeck/shared/browser'
import { useEffect, useState } from 'react'
import { DEFAULT_TAB_GROUP_SETTINGS, normalizeTabGroupSettings, getTabGroupSettings, setTabGroupSettings } from './preferences'
import { LINK_GROUP_ORIGINS, STORAGE_KEYS, type TabGroupSettings } from './types'

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : '保存设置失败，请稍后重试。'
}

/**
 * 展示并保存链接标签组开关。
 *
 * 开关每次变更都会立即写入本地存储；写入失败时保留当前状态，方便用户重试。
 */
export function TabGroupSettingsPanel() {
  const [settings, setSettings] = useState<TabGroupSettings>(DEFAULT_TAB_GROUP_SETTINGS)
  const [error, setError] = useState<string>()
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [hasSiteAccess, setHasSiteAccess] = useState(false)
  const permissions = globalThis.chrome?.permissions

  useEffect(() => subscribeLocalSetting(STORAGE_KEYS.tabGroupSettings, (value) => setSettings(normalizeTabGroupSettings(value))), [])

  useEffect(() => {
    let alive = true
    void Promise.all([getTabGroupSettings(), permissions?.contains({ origins: LINK_GROUP_ORIGINS })])
      .then(([saved, granted]) => {
        if (!alive) return
        setSettings(saved)
        setHasSiteAccess(granted === true)
      })
      .catch((caught: unknown) => {
        if (alive) setError(errorMessage(caught))
      })
      .finally(() => {
        if (alive) setLoading(false)
      })
    return () => {
      alive = false
    }
  }, [permissions])

  const save = async (next: TabGroupSettings): Promise<void> => {
    setError(undefined)
    setSaving(true)
    try {
      if (next.enabled && permissions && !hasSiteAccess) {
        setHasSiteAccess(await permissions.request({ origins: LINK_GROUP_ORIGINS }))
      }
      await setTabGroupSettings(next)
      // 只有持久化成功的值才更新界面，失败时保留原状态供重试。
      setSettings(next)
    } catch (caught) {
      setError(errorMessage(caught))
    } finally {
      setSaving(false)
    }
  }

  return (
    <section className="settings__section tab-group-settings" aria-labelledby="tab-group-title">
      <div className="tab-group-settings__heading">
        <div>
          <h3 id="tab-group-title">链接标签组</h3>
          <small>按住 ⌘（Windows / Linux 用 Ctrl）点击链接，在新标签页打开并成组。</small>
        </div>
        {saving && <span className="tab-group-settings__saving">保存中…</span>}
      </div>
      <label className="settings__option">
        <input
          type="checkbox"
          checked={settings.enabled}
          disabled={loading || saving}
          onChange={(event) => void save({ enabled: event.target.checked })}
        />
        <span><strong>启用链接标签组</strong><small>已成组页面打开的新标签页会加入原组。识别 ⌘ / Ctrl 点击需要网站访问权限。</small></span>
      </label>
      {settings.enabled && permissions && !hasSiteAccess && (
        <button type="button" className="button button--quiet" disabled={saving} onClick={() => void save(settings)}>
          授权网站访问以识别快捷点击
        </button>
      )}
      {error && <p className="form__error" role="alert">{error}</p>}
    </section>
  )
}
