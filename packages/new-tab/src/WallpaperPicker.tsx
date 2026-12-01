import { useEffect, useRef, useState } from 'react'
import type { SourceWallpaper, UnsplashWallpaperId } from './types'
import { loadWallhavenWallpapers, UNSPLASH_WALLPAPERS, wallpaperCredit, wallpaperImageUrl } from './wallpaperSources'

type WallpaperPickerProps = {
  selected?: SourceWallpaper
  disabled: boolean
  onSelect: (wallpaper: SourceWallpaper) => Promise<void>
}

export function WallpaperPicker({ selected, disabled, onSelect }: WallpaperPickerProps) {
  const [source, setSource] = useState<SourceWallpaper['source'] | null>(selected?.source ?? null)
  const [wallhaven, setWallhaven] = useState<Awaited<ReturnType<typeof loadWallhavenWallpapers>>>()
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string>()
  const request = useRef<AbortController | null>(null)

  useEffect(() => () => request.current?.abort(), [])

  const refreshWallhaven = async () => {
    const controller = new AbortController()
    request.current = controller
    setLoading(true)
    setError(undefined)
    try {
      const photos = await loadWallhavenWallpapers(controller.signal)
      if (!controller.signal.aborted) setWallhaven(photos)
    } catch (caught) {
      if (!controller.signal.aborted) setError(caught instanceof Error ? caught.message : '无法载入 Wallhaven 壁纸。')
    } finally {
      if (!controller.signal.aborted) setLoading(false)
    }
  }

  const photos = source === 'unsplash'
    ? (Object.keys(UNSPLASH_WALLPAPERS) as UnsplashWallpaperId[]).map((id) => {
      const wallpaper: SourceWallpaper = { source: 'unsplash', id }
      return { wallpaper, thumbnail: wallpaperImageUrl(wallpaper), resolution: undefined }
    })
    : wallhaven

  return (
    <section className="bg-modal__section" aria-label="壁纸来源">
      <h3>壁纸来源</h3>
      <div className="bg-modal__upload-row">
        <button className="button button--quiet" type="button" aria-expanded={source === 'wallhaven'} disabled={disabled}
          onClick={() => {
            if (source === 'wallhaven') {
              setSource(null)
            } else {
              setSource('wallhaven')
              if (!wallhaven && !loading) void refreshWallhaven()
            }
          }}>
          Wallhaven
        </button>
        <button className="button button--quiet" type="button" aria-expanded={source === 'unsplash'} disabled={disabled}
          onClick={() => setSource(source === 'unsplash' ? null : 'unsplash')}>
          Unsplash
        </button>
      </div>
      {source && (
        <>
          {source === 'wallhaven' && (
            <div className="bg-modal__source-actions">
              <a href="https://wallhaven.cc/" target="_blank" rel="noreferrer">访问 Wallhaven</a>
              <button className="button button--quiet" type="button" disabled={disabled || loading}
                onClick={() => void refreshWallhaven()}>
                {wallhaven?.length ? '换一批' : '加载壁纸'}
              </button>
            </div>
          )}
          {source === 'wallhaven' && loading && <p className="bg-modal__note" role="status">正在加载 Wallhaven 壁纸…</p>}
          {source === 'wallhaven' && error && <p className="form__error" role="alert">{error}</p>}
          {source === 'wallhaven' && !loading && !error && wallhaven?.length === 0 && (
            <p className="bg-modal__note">这批没有可显示的壁纸，请重新加载。</p>
          )}
          {Boolean(photos?.length) && (
            <div className="bg-modal__wallpapers">
              {photos?.map(({ wallpaper, thumbnail, resolution }) => {
                const credit = wallpaperCredit(wallpaper)
                const active = selected?.source === wallpaper.source && selected.id === wallpaper.id
                return (
                  <button className="bg-modal__wallpaper" key={wallpaper.id} type="button" disabled={disabled}
                    aria-label={`应用 ${credit.title}`} aria-pressed={active}
                    onClick={() => void onSelect(wallpaper)}>
                    <img src={thumbnail} alt="" referrerPolicy="no-referrer" />
                    <span>{resolution ?? credit.title}</span>
                  </button>
                )
              })}
            </div>
          )}
        </>
      )}
    </section>
  )
}
