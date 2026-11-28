import { useEffect, useState } from 'react'
import type { TagClickMode } from '@linkdeck/bookmarks'
import { subscribeTagClickMode, getTagClickMode, setTagClickMode } from '@linkdeck/bookmarks/preferences'
import { GitHubSyncStatus } from '@linkdeck/github-sync/status'
import { useGitHubSyncState } from '@linkdeck/github-sync/use-state'
import { NewTabPage } from '@linkdeck/new-tab/page'
import { openManagerPage } from './navigation'
import { SettingsModal } from './SettingsModal'

export default function NewTabApp() {
  const { state } = useGitHubSyncState()
  const [tagClickMode, setTagClickModeState] = useState<TagClickMode>('modifier-multi')

  useEffect(() => subscribeTagClickMode(setTagClickModeState), [])

  useEffect(() => {
    let alive = true
    void getTagClickMode().then((mode) => {
      if (alive) setTagClickModeState(mode)
    }).catch(() => undefined)
    return () => {
      alive = false
    }
  }, [])

  const selectTagClickMode = (mode: TagClickMode) => {
    setTagClickModeState(mode)
    void setTagClickMode(mode)
  }

  return (
    <NewTabPage
      syncStatus={<GitHubSyncStatus state={state} />}
      onOpenManager={() => void openManagerPage()}
      renderSettings={({ onClose }) => (
        <SettingsModal mode={tagClickMode} onSelectMode={selectTagClickMode} onClose={onClose} />
      )}
    />
  )
}
