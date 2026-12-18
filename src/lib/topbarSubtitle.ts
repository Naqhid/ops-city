import { useSyncExternalStore } from 'react'

// Single source of truth for the page description shown under the breadcrumb.
// The page that set it last owns it; when that page unmounts it clears it.
let current: { owner: symbol; text: string } | null = null
const listeners = new Set<() => void>()
const emit = () => listeners.forEach(l => l())

export function setTopbarSubtitle(owner: symbol, text: string) {
  if (current?.owner === owner && current.text === text) return
  current = { owner, text }
  emit()
}

export function clearTopbarSubtitle(owner: symbol) {
  if (current?.owner !== owner) return
  current = null
  emit()
}

export function useTopbarSubtitle(): string {
  return useSyncExternalStore(
    cb => { listeners.add(cb); return () => { listeners.delete(cb) } },
    () => current?.text ?? '',
  )
}
