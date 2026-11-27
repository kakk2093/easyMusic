import { useSyncExternalStore } from 'react'
import { store, transport } from '../state/app'
import type { AppState } from '../state/store'

/** Subscribe to a slice of the app state. The selector must return a stable reference. */
export function useAppState<T>(selector: (s: AppState) => T): T {
  return useSyncExternalStore(store.subscribe, () => selector(store.getState()))
}

export function usePlayhead(): number {
  return useSyncExternalStore(transport.subscribe, () => transport.currentStep)
}

export function useSongPlayhead(): number {
  return useSyncExternalStore(transport.subscribe, () => transport.currentSongStep)
}

export function useIsPlaying(): boolean {
  return useSyncExternalStore(transport.subscribe, () => transport.isPlaying)
}
