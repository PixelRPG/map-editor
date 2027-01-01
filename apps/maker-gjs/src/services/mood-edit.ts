import type { MapMood } from '@pixelrpg/engine'
import { ATMOSPHERE, moodsOn } from '@pixelrpg/gjs/mood-picker'

import type { GameMaps } from './game-maps.ts'
import { type HeroKitStore, turnSystemOn } from './hero-kit.ts'
import type { UndoOffer } from './undo-toasts.ts'

type SystemStore = Pick<HeroKitStore, 'data' | 'setGameSystemEnabled' | 'setGameSystems'>

/** The slice of the `ProjectStore` a mood is chosen through. */
export type MoodStore = SystemStore & { readonly maps: Pick<GameMaps, 'mapMood' | 'setMapMood'> }

/**
 * Switch moods on for a mood that was just chosen, or no run would show it.
 * `null` when they are on, and for full light, which looks the same without.
 */
export function turnMoodsOn(store: SystemStore, mood: MapMood | null): UndoOffer | null {
  if (!mood || mood === 'clear' || !store.data || moodsOn(store.data)) return null
  return { undo: turnSystemOn(store, ATMOSPHERE), left: () => moodsOn(store.data) }
}

/**
 * Give a map a mood (`null` = full light). `null` when nothing is different.
 * The way back takes back all of it: a map has no undo stack of its own.
 */
export function chooseMapMood(
  store: MoodStore,
  mapId: string,
  mood: MapMood | null,
): { turnedOn: boolean; offer: UndoOffer } | null {
  const previous = store.maps.mapMood(mapId)
  const changed = store.maps.setMapMood(mapId, mood)
  const system = turnMoodsOn(store, mood)
  if (!changed && !system) return null
  return {
    turnedOn: system !== null,
    offer: {
      undo: () => {
        if (changed) store.maps.setMapMood(mapId, previous)
        system?.undo()
      },
      left: () => JSON.stringify([store.maps.mapMood(mapId), system?.left()]),
    },
  }
}
