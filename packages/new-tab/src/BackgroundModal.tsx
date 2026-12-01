import { useEffect, useRef, useState, type ChangeEvent } from 'react'
import { Icon } from '@linkdeck/ui/icon'
import { Modal } from '@linkdeck/ui/modal'
import { favoriteId, openWallpaperFavorites, photoSource, type WallpaperPhoto } from './wallpaperFavorites'
import { readWallpaperFile } from './preferences'
import { WallpaperPicker } from './WallpaperPicker'
import { wallpaperCredit } from './wallpaperSources'
import {
  BACKGROUND_PRESETS,
  DEFAULT_NEW_TAB_BACKGROUND,
  type BingWallpaper,
  type NewTabBackground,
} from './types'

type BackgroundModalProps = {
  background: NewTabBackground
  bingWallpaper: BingWallpaper | null
  onSelect: (next: NewTabBackground) => Promise<void>
  onRefreshBing: () => Promise<void>
  onClose: () => void
}

export function BackgroundModal({ background, bingWallpaper, onSelect, onRefreshBing, onClose }: BackgroundModalProps) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  const fileInputRef = useRef<HTMLInputElement>(null)

  const [favorites, setFavorites] = useState<{ id: string; photo: WallpaperPhoto }[]>([])
  const currentPhoto: WallpaperPhoto | null = background.kind === 'bing' && bingWallpaper
    ? { kind: 'fixed-bing', wallpaper: bingWallpaper }
    : background.kind === 'custom' || background.kind === 'fixed-bing' || background.kind === 'fixed-wallpaper' ? background : null
  const saved = currentPhoto && favorites.some(({ photo }) => photoSource(photo) === photoSource(currentPhoto))

  useEffect(() => {
    let active = true
    void openWallpaperFavorites().then(async (database) => {
      try {
        const photos = await database.getAll('photos')
        if (active) setFavorites(photos)
      } finally {
        database.close()
      }
    }).catch(() => {
      if (active) setError('无法读取本机壁纸收藏。')
    })
    return () => { active = false }
  }, [])

  const changeFavorite = async (photo: WallpaperPhoto, remove: boolean) => {
    setBusy(true)
    setError(undefined)
    try {
      const id = await favoriteId(photo)
      const database = await openWallpaperFavorites()
      try {
        if (remove) await database.delete('photos', id)
        else await database.put('photos', { id, photo })
        setFavorites(await database.getAll('photos'))
      } finally {
        database.close()
      }
    } catch {
      setError('更新壁纸收藏失败，请检查本机存储空间后重试。')
    } finally {
      setBusy(false)
    }
  }

  const apply = async (next: NewTabBackground) => {
    setBusy(true)
    setError(undefined)
    try {
      await onSelect(next)
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : '保存背景设置失败，请稍后重试。')
    } finally {
      setBusy(false)
    }
  }

  const handleRefreshBing = async () => {
    setBusy(true)
    setError(undefined)
    try {
      await onRefreshBing()
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : '刷新 Bing 每日壁纸失败，请稍后重试。')
    } finally {
      setBusy(false)
    }
  }

  const handleFileChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    setBusy(true)
    setError(undefined)
    try {
      const imageDataUrl = await readWallpaperFile(file)
      await onSelect({ kind: 'custom', imageDataUrl })
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : '无法加载壁纸图片，请重试。')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal title="背景设置" onClose={onClose}>
      <div className="bg-modal">
        <section className="bg-modal__section" aria-label="内置背景风格">
          <h3>内置风格</h3>
          <div className="bg-modal__presets">
            {BACKGROUND_PRESETS.map((preset) => {
              const active = background.kind === 'preset' && background.preset === preset.id
              return (
                <button
                  key={preset.id}
                  type="button"
                  className={`bg-modal__preset ${active ? 'bg-modal__preset--active' : ''}`}
                  aria-pressed={active}
                  disabled={busy}
                  onClick={() => void apply({ kind: 'preset', preset: preset.id })}
                >
                  <span className={`bg-modal__swatch bg-modal__swatch--${preset.id}`} aria-hidden="true" />
                  <span className="bg-modal__preset-copy">
                    <strong>{preset.label}</strong>
                    <small>{preset.description}</small>
                  </span>
                </button>
              )
            })}
          </div>
        </section>

        <section className="bg-modal__section" aria-label="Bing 每日壁纸">
          <h3>Bing 每日壁纸</h3>
          <button
            type="button"
            className={`bg-modal__preset ${background.kind === 'bing' ? 'bg-modal__preset--active' : ''}`}
            aria-pressed={background.kind === 'bing'}
            disabled={busy}
            onClick={() => void apply({ kind: 'bing' })}
          >
            <span className="bg-modal__swatch bg-modal__swatch--bing" aria-hidden="true" />
            <span className="bg-modal__preset-copy">
              <strong>Bing 每日壁纸</strong>
              <small>每日自动更新必应精选摄影壁纸</small>
            </span>
          </button>
          {background.kind === 'bing' && (
            <>
              {bingWallpaper && (
                <div className="bg-modal__preview-wrap">
                  <img
                    className="bg-modal__preview"
                    src={bingWallpaper.imageUrl}
                    alt={bingWallpaper.title || 'Bing 每日壁纸预览'}
                  />
                </div>
              )}
              <div className="bg-modal__bing-meta">
                <span className="bg-modal__bing-caption">
                  {bingWallpaper?.copyright || bingWallpaper?.title || '正在获取今日壁纸…'}
                </span>
                <button
                  className="button button--quiet"
                  type="button"
                  disabled={busy}
                  onClick={() => void handleRefreshBing()}
                >
                  <Icon name="refresh" size={14} />
                  <span>刷新今日壁纸</span>
                </button>
              </div>
            </>
          )}
          <p className="bg-modal__note">启用后每日自动从 www.bing.com 获取当日壁纸，缓存仅保存在当前浏览器本地，不会同步。</p>
        </section>

        <WallpaperPicker
          selected={background.kind === 'fixed-wallpaper' ? background.wallpaper : undefined}
          disabled={busy}
          onSelect={(wallpaper) => apply({ kind: 'fixed-wallpaper', wallpaper })}
        />

        <section className="bg-modal__section" aria-label="自定义本地壁纸">
          <h3>自定义本地壁纸</h3>
          <input
            ref={fileInputRef}
            className="newtab-sr-only"
            type="file"
            accept="image/jpeg,image/png,image/webp,image/avif"
            aria-label="选择本地壁纸图片"
            onChange={(event) => void handleFileChange(event)}
          />
          <div className="bg-modal__upload-row">
            <button
              className="button button--quiet"
              type="button"
              disabled={busy}
              onClick={() => fileInputRef.current?.click()}
            >
              <Icon name="image" size={15} />
              <span>上传本地图片</span>
            </button>
            {background.kind === 'custom' && (
              <button
                className="button button--danger"
                type="button"
                disabled={busy}
                onClick={() => void apply(DEFAULT_NEW_TAB_BACKGROUND)}
              >
                移除壁纸
              </button>
            )}
          </div>
          {background.kind === 'custom' && (
            <div className="bg-modal__preview-wrap">
              <img className="bg-modal__preview" src={background.imageDataUrl} alt="当前自定义壁纸预览" />
            </div>
          )}
          <p className="bg-modal__note">支持 4 MB 以内的 JPG、PNG、WebP 或 AVIF 图片；仅保存在当前浏览器本地，不会上传或同步。</p>
        </section>

        <section className="bg-modal__section" aria-label="壁纸收藏">
          <h3>壁纸收藏</h3>
          {currentPhoto && (
            <button className="button button--quiet" type="button" disabled={busy || Boolean(saved)}
              onClick={() => void changeFavorite(currentPhoto, false)}>
              {saved ? '当前壁纸已收藏' : '收藏当前壁纸'}
            </button>
          )}
          {favorites.map(({ id, photo }, index) => {
            const title = photo.kind === 'custom' ? `本地壁纸 ${index + 1}`
              : photo.kind === 'fixed-wallpaper' ? wallpaperCredit(photo.wallpaper).title
                : photo.wallpaper.title || photo.wallpaper.date
            const selected = background.kind === photo.kind && currentPhoto && photoSource(currentPhoto) === photoSource(photo)
            return (
              <div className="bg-modal__upload-row" key={id}>
                <button className={`bg-modal__preset ${selected ? 'bg-modal__preset--active' : ''}`}
                  type="button" disabled={busy} aria-pressed={Boolean(selected)}
                  onClick={() => void apply(photo)}>
                  <img className="bg-modal__swatch" src={photoSource(photo)} alt="" loading="lazy" />
                  <span>{title}</span>
                </button>
                <button className="button button--quiet" type="button" disabled={busy}
                  aria-label={`取消收藏 ${title}`} onClick={() => void changeFavorite(photo, true)}>取消收藏</button>
              </div>
            )
          })}
          {!favorites.length && <p className="bg-modal__note">选用图片背景后，可以在这里收藏当前壁纸。</p>}
        </section>

        {error && <p className="form__error" role="alert">{error}</p>}
      </div>
      <footer className="form__footer form__footer--end">
        <button className="button button--ink" type="button" onClick={onClose}>完成</button>
      </footer>
    </Modal>
  )
}
