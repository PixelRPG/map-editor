import { describe, expect, it } from '@gjsify/unit'
import type { MapData } from '../types/data/index.ts'
import { MUSIC_CROSSFADE_MS, musicAt, planMusic } from './music-plan.ts'

export default async () => {
  await describe('planMusic', async () => {
    await it('keeps the music when both maps name the same sound, whatever the volume', async () => {
      expect(planMusic({ soundId: 'forest-ambience' }, { soundId: 'forest-ambience' })).toBe('keep')
      expect(planMusic({ soundId: 'a', volume: 0.2 }, { soundId: 'a', volume: 0.9 })).toBe('keep')
    })

    await it('starts when only the next map has music', async () => {
      expect(planMusic(null, { soundId: 'a' })).toBe('start')
      expect(planMusic(undefined, { soundId: 'a' })).toBe('start')
    })

    await it('stops when only the current map has music', async () => {
      expect(planMusic({ soundId: 'a' }, null)).toBe('stop')
      expect(planMusic({ soundId: 'a' }, undefined)).toBe('stop')
    })

    await it('crossfades between two different sounds', async () => {
      expect(planMusic({ soundId: 'a' }, { soundId: 'b' })).toBe('crossfade')
    })

    await it('does nothing when neither side has music', async () => {
      expect(planMusic(null, null)).toBe('keep')
      expect(planMusic(undefined, undefined)).toBe('keep')
    })

    await it('fades over 600 ms', async () => {
      expect(MUSIC_CROSSFADE_MS).toBe(600)
    })
  })

  await describe('musicAt', async () => {
    const song = { soundId: 'song' }
    const pond = { soundId: 'pond', volume: 0.5 }
    const map: Pick<MapData, 'music' | 'zones'> = {
      music: song,
      zones: [
        { id: 'pond', name: 'Pond', music: pond, cells: [[2, 3, 5]] },
        { id: 'lawn', name: 'Lawn', cells: [[3, 3, 5]] },
      ],
    }
    const inPond = { tileX: 3, tileY: 2 }
    const all = () => true

    await it('is the music of the zone, else the one of the map', async () => {
      expect(musicAt(map, inPond, all)).toBe(pond)
      expect(musicAt(map, { tileX: 3, tileY: 3 }, all)).toBe(song)
      expect(musicAt(map, { tileX: 2, tileY: 2 }, all)).toBe(song)
      expect(musicAt(map, null, all)).toBe(song)
      expect(musicAt({}, inPond, all)).toBe(null)
    })

    await it('passes over a sound the game does not have', async () => {
      expect(musicAt(map, inPond, (id) => id !== 'pond')).toBe(song)
      expect(musicAt(map, inPond, () => false)).toBe(null)
    })
  })
}
