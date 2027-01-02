import { describe, expect, it } from '@gjsify/unit'

import { wholeGame } from '../utils/shipped-game.fixture.ts'
import type { GameProjectData, MapData } from '../types'
import { findSoundUsages } from './sound-usages'

const sfx = (sound: string) => ({ id: sound, type: 'play-sfx', sound })
const music = (to: string, soundId: string) => ({ id: soundId, type: 'change-music', to, soundId })

const project = {
  entityLibrary: [
    {
      id: 'bell',
      name: 'Bell',
      components: [
        { type: 'item', itemId: 'gem', pickupSound: 'ding' },
        { type: 'weapon', sound: 'swish' },
        {
          type: 'actions',
          actions: [
            { id: 'a', type: 'ask', prompt: 'q', options: [{ id: 'o', label: 'yes', actions: [sfx('deep')] }] },
          ],
        },
      ],
      states: [
        {
          id: 's',
          components: [{ type: 'actions', actions: [sfx('later'), music('sound', 'sad'), music('silence', 'old')] }],
        },
      ],
    },
  ],
  items: [{ id: 'horn', name: 'Horn', use: { actions: [sfx('toot')] } }],
  routines: [{ id: 'r', name: 'R', actions: [sfx('toot')] }],
  gameSystems: { audio: { enabled: true, config: { door: 'creak', step: '' } } },
} as unknown as GameProjectData

const map = {
  id: 'm',
  music: { soundId: 'song' },
  zones: [{ id: 'z', music: { soundId: 'song' } }],
  objectPlacements: [
    { id: 'p', defId: 'bell', overrides: { components: [{ type: 'actions', actions: [sfx('here')] }] } },
    { id: 'q', inline: { id: 'i', name: 'I', components: [{ type: 'item', pickupSound: 'ding' }] } },
  ],
} as unknown as MapData

export default async () => {
  await describe('findSoundUsages', async () => {
    await it('finds a sound wherever a game can name one', async () => {
      const usages = findSoundUsages(project, [map], [
        { id: 'floor', sprites: [{ id: 0, tileProperties: { footstepSound: 'crunch' } }] },
      ] as never)
      const short = [...usages].map(([id, list]) => [
        id,
        ...list.map((u) => `${u.via} ${u.mapId ?? '-'} ${u.placementId ?? '-'} ${u.owner.kind}:${u.owner.id}`),
      ])
      expect(short).toStrictEqual([
        ['ding', 'pickup - - thing:bell', 'pickup m q thing:i'],
        ['swish', 'swing - - thing:bell'],
        ['deep', 'play-sfx - - thing:bell'],
        ['later', 'play-sfx - - thing:bell'],
        ['sad', 'change-music - - thing:bell'],
        ['toot', 'play-sfx - - item:horn', 'play-sfx - - routine:r'],
        ['song', 'music m - map:m', 'music m - area:z'],
        ['here', 'play-sfx m p thing:bell'],
        ['crunch', 'ground - - game:floor'],
        ['hurt', 'hit - - game:', 'stars - - game:'],
        ['creak', 'door - - game:'],
        // Its bank is older than the splash.
        ['step', 'lift - - game:', 'throw - - game:', 'splash - - game:'],
        ['bump', 'break - - game:'],
      ])
    })

    await it('names only sounds the bank of the shipped game has', async () => {
      const { project: shipped, maps } = wholeGame('harvest')
      const bank = new Set(shipped.sounds?.map((sound) => sound.id))
      const used = [...findSoundUsages(shipped, maps).keys()]
      expect(used.length > 3).toBe(true)
      expect(used.filter((id) => !bank.has(id))).toStrictEqual([])
    })
  })
}
