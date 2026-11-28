import { describe, expect, it } from 'vitest'
import type { CollectionSnapshot } from '@linkdeck/bookmarks'
import {
  MAX_IMPORT_FILE_BYTES,
  createBackup,
  parseBackupJson,
  readBackupFile,
  serializeBackup,
} from './data-transfer'

const snapshot: CollectionSnapshot = {
  meta: { schemaVersion: 2, tags: [{ id: 'work', name: '工作', pinned: false, createdAt: 100, updatedAt: 200 }] },
  bookmarks: [{ id: 'bookmark-1', tagIds: ['work'], title: 'GitHub', url: 'https://github.com/', createdAt: 300, updatedAt: 400 }],
}

describe('LinkDeck JSON backup', () => {
  it('exports and parses v2 data', () => {
    const exportedAt = new Date('2026-08-09T08:00:00.000Z')
    expect(parseBackupJson(serializeBackup(snapshot, exportedAt))).toEqual(createBackup(snapshot, exportedAt))
  })

  it('defaults missing v2 pin state to false and preserves pinned tags in backups', () => {
    const legacyV2 = JSON.parse(serializeBackup(snapshot))
    delete legacyV2.data.meta.tags[0].pinned
    expect(parseBackupJson(JSON.stringify(legacyV2)).data.meta.tags[0]?.pinned).toBe(false)

    const pinned = { ...snapshot, meta: { ...snapshot.meta, tags: [{ ...snapshot.meta.tags[0]!, pinned: true }] } }
    expect(parseBackupJson(serializeBackup(pinned)).data.meta.tags[0]?.pinned).toBe(true)
  })

  it('accepts v1 data and normalizes it into multi-tag v2', () => {
    const legacy = {
      app: 'LinkDeck', formatVersion: 1, exportedAt: '2026-08-09T08:00:00.000Z',
      data: {
        meta: { schemaVersion: 1, groups: [{ id: 'work', name: '工作', createdAt: 1, updatedAt: 1 }] },
        bookmarks: [{ id: 'github', groupId: 'work', title: 'GitHub', url: 'https://github.com/', createdAt: 2, updatedAt: 2 }],
      },
    }
    expect(parseBackupJson(JSON.stringify(legacy))).toMatchObject({
      formatVersion: 2,
      data: { meta: { tags: [{ id: 'work', name: '工作' }] }, bookmarks: [{ tagIds: ['work'] }] },
    })
  })

  it('rejects invalid JSON, unsupported formats, invalid tag references, and duplicate URLs', () => {
    expect(() => parseBackupJson('{')).toThrow('无法解析 JSON')
    expect(() => parseBackupJson(JSON.stringify({ ...createBackup(snapshot), formatVersion: 3 }))).toThrow('受支持')

    const missingTag = createBackup(snapshot)
    missingTag.data.bookmarks[0]!.tagIds = ['missing']
    expect(() => parseBackupJson(JSON.stringify(missingTag))).toThrow('不存在的标签')

    const duplicateUrl = createBackup(snapshot)
    duplicateUrl.data.bookmarks.push({ ...snapshot.bookmarks[0]!, id: 'bookmark-2', tagIds: [] })
    expect(() => parseBackupJson(JSON.stringify(duplicateUrl))).toThrow('存在重复网址')
  })

  it('rejects oversized files before reading', async () => {
    const file = new File([new Uint8Array(MAX_IMPORT_FILE_BYTES + 1)], 'oversized.json', { type: 'application/json' })
    await expect(readBackupFile(file)).rejects.toThrow('不能超过 1 MB')
  })

  it('accepts more than 30 tags when the storage quota permits it', () => {
    const manyTags: CollectionSnapshot = {
      meta: { schemaVersion: 2, tags: Array.from({ length: 31 }, (_, index) => ({
        id: `tag-${index}`, name: `标签 ${index}`, pinned: false, createdAt: index, updatedAt: index,
      })) },
      bookmarks: [],
    }

    expect(parseBackupJson(serializeBackup(manyTags)).data.meta.tags).toHaveLength(31)
  })

  it('preserves optional pinnedAt in v2 backups and rejects invalid pinnedAt values', () => {
    const parsedWithoutPin = parseBackupJson(serializeBackup(snapshot))
    expect(parsedWithoutPin.data.bookmarks[0]).not.toHaveProperty('pinnedAt')

    const pinnedSnapshot: CollectionSnapshot = {
      ...snapshot,
      bookmarks: [{ ...snapshot.bookmarks[0]!, pinnedAt: 1_700_000_000_000 }],
    }
    const parsedWithPin = parseBackupJson(serializeBackup(pinnedSnapshot))
    expect(parsedWithPin.data.bookmarks[0]?.pinnedAt).toBe(1_700_000_000_000)

    for (const badValue of [-1, 1.5, '123', null]) {
      const invalidBackup = createBackup(snapshot)
      ;(invalidBackup.data.bookmarks[0] as Record<string, unknown>).pinnedAt = badValue
      expect(() => parseBackupJson(JSON.stringify(invalidBackup))).toThrow('固定时间格式不正确')
    }
  })
})
