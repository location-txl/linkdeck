import { openDB, type DBSchema } from 'idb'
import type { NewTabBackground } from './types'

export type WallpaperPhoto = Extract<NewTabBackground, { kind: 'fixed-bing' | 'custom' }>
interface WallpaperDatabase extends DBSchema {
  photos: { key: string; value: { id: string; photo: WallpaperPhoto } }
}

export function photoSource(photo: WallpaperPhoto) {
  return photo.kind === 'custom' ? photo.imageDataUrl : photo.wallpaper.imageUrl
}

export async function openWallpaperFavorites() {
  return openDB<WallpaperDatabase>('linkdeck-wallpaper-favorites', 1, {
    upgrade(database) {
      database.createObjectStore('photos', { keyPath: 'id' })
    },
  })
}

export async function favoriteId(photo: WallpaperPhoto) {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(photoSource(photo)))
  return Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, '0')).join('')
}
