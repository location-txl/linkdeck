import { UserFacingError } from '@linkdeck/shared'
import type { SourceWallpaper, UnsplashWallpaperId } from './types'

export const UNSPLASH_WALLPAPERS: Record<UnsplashWallpaperId, { title: string; photographer: string; page: string }> = {
  'mountain-lake': {
    title: '山间湖泊',
    photographer: 'Jonny Gios',
    page: 'https://unsplash.com/photos/mountain-landscape-reflected-in-a-calm-lake-IWhpMyaol8c',
  },
  'sand-dunes': {
    title: '纳米比亚沙丘',
    photographer: 'Jules Bassoleil',
    page: 'https://unsplash.com/photos/a-desert-landscape-with-sand-dunes-gpX3TRNDf4E',
  },
  'misty-coast': {
    title: '薄雾海岸',
    photographer: 'Venti Views',
    page: 'https://unsplash.com/photos/rocky-coastline-with-misty-ocean-waves-7wL-HlNfi4Y',
  },
}

export const WALLHAVEN_API_URL = 'https://wallhaven.cc/api/v1/search?categories=110&purity=100&atleast=1920x1080&ratios=16x9&sorting=random'
const WALLHAVEN_TIMEOUT_MS = 10_000

type WallhavenWallpaper = Extract<SourceWallpaper, { source: 'wallhaven' }>

export function normalizeSourceWallpaper(value: unknown): SourceWallpaper | null {
  if (!value || typeof value !== 'object') return null
  const candidate = value as Partial<SourceWallpaper>
  if (typeof candidate.id !== 'string') return null
  if (candidate.source === 'unsplash' && Object.hasOwn(UNSPLASH_WALLPAPERS, candidate.id)) {
    return { source: 'unsplash', id: candidate.id }
  }
  if (candidate.source === 'wallhaven' && /^[a-z0-9]{6}$/.test(candidate.id)
    && (candidate.format === 'jpg' || candidate.format === 'png')) {
    return { source: 'wallhaven', id: candidate.id, format: candidate.format }
  }
  return null
}

export function wallpaperImageUrl(wallpaper: SourceWallpaper): string {
  const { id } = wallpaper
  return wallpaper.source === 'unsplash'
    ? `/wallpapers/unsplash/${id}.webp`
    : `https://w.wallhaven.cc/full/${id.slice(0, 2)}/wallhaven-${id}.${wallpaper.format}`
}

export function wallpaperCredit(wallpaper: SourceWallpaper) {
  if (wallpaper.source === 'unsplash') {
    const { title, photographer, page } = UNSPLASH_WALLPAPERS[wallpaper.id]
    return { title, label: `${photographer} / Unsplash`, url: page }
  }
  return { title: `Wallhaven ${wallpaper.id}`, label: '图片来源：Wallhaven', url: `https://wallhaven.cc/w/${wallpaper.id}` }
}

export async function loadWallhavenImage(url: string) {
  const image = new Image()
  image.referrerPolicy = 'no-referrer'
  image.src = url
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    await Promise.race([
      image.decode(),
      new Promise<never>((_, reject) => { timer = setTimeout(reject, WALLHAVEN_TIMEOUT_MS) }),
    ])
  } catch {
    image.removeAttribute('src')
    throw new UserFacingError('无法加载 Wallhaven 原图，请重试或选择其他壁纸。')
  } finally {
    clearTimeout(timer)
  }
}

export async function loadWallhavenWallpapers(signal: AbortSignal) {
  if (typeof chrome === 'undefined' || !chrome.permissions?.request) {
    throw new UserFacingError('请在安装了 LinkDeck 的浏览器中浏览 Wallhaven。')
  }
  if (!await chrome.permissions.request({ origins: ['https://wallhaven.cc/*'] })) {
    throw new UserFacingError('需要允许访问 wallhaven.cc 才能浏览壁纸。')
  }

  const requestSignal = AbortSignal.any([signal, AbortSignal.timeout(WALLHAVEN_TIMEOUT_MS)])
  const unavailable = () => new UserFacingError(requestSignal.reason?.name === 'TimeoutError'
    ? 'Wallhaven 响应超时，请重试。'
    : '暂时无法读取 Wallhaven，请稍后重试。')
  const response = await fetch(WALLHAVEN_API_URL, { credentials: 'omit', signal: requestSignal }).catch(() => { throw unavailable() })
  if (!response.ok) throw unavailable()
  const payload = await response.json().catch(() => { throw unavailable() })
  if (!Array.isArray(payload?.data)) throw unavailable()

  const wallpapers = new Map<string, { wallpaper: WallhavenWallpaper; thumbnail: string; resolution: string }>()
  for (const value of payload.data) {
    const { id, path, purity, resolution, thumbs } = value ?? {}
    if (purity !== 'sfw' || typeof path !== 'string' || typeof resolution !== 'string' || !/^\d+x\d+$/.test(resolution)) continue
    const wallpaper = normalizeSourceWallpaper({ source: 'wallhaven', id, format: path.split('.').at(-1) })
    if (wallpaper?.source !== 'wallhaven' || path !== wallpaperImageUrl(wallpaper)) continue
    const thumbnail = `https://th.wallhaven.cc/small/${wallpaper.id.slice(0, 2)}/${wallpaper.id}.jpg`
    if (thumbs?.small !== thumbnail) continue
    wallpapers.set(wallpaper.id, { wallpaper, thumbnail, resolution: resolution.replace('x', ' × ') })
    if (wallpapers.size === 6) break
  }
  return [...wallpapers.values()]
}
