import { describe, expect, it } from '@gjsify/unit'

import type { SessionTxt } from './lan-discovery.ts'
import type { DiscoveredService } from './lan-discovery-parse.ts'
import { advertisementOf, announcer, roomKey, roomPass } from './session-advertisement.ts'
import { applyDiscoveryEvent, type DiscoveredByRoom, findRoom } from './session-discovery-index.ts'

const GAME = { roomId: 'ukiu8fi3', gameName: () => 'New game', hostDisplayName: 'Mia Nguyen' }

export default async () => {
  await describe('what a shared game says on the network', async () => {
    await it('says neither the code nor a name when it is hidden', async () => {
      const said = JSON.stringify(advertisementOf(GAME, 4711, false))
      for (const word of ['ukiu8fi3', 'New game', 'Mia', 'Nguyen']) expect(said).not.toContain(word)
    })

    await it('is found by the code all the same, and is in no list', async () => {
      const { name, port, txt } = advertisementOf(GAME, 4711, false)
      const service: DiscoveredService = { name, port, host: 'a.local', address: '10.0.0.1', txt: { ...txt } }
      const index: DiscoveredByRoom = new Map()
      expect(applyDiscoveryEvent(index, { kind: 'resolved', service })).toStrictEqual({ kind: 'hidden' })
      expect(findRoom(index, 'ukiu8fi3')?.port).toBe(4711)
      expect(findRoom(index, 'ukiu8fi4')).toBeNull()
      applyDiscoveryEvent(index, { kind: 'gone', serviceName: name })
      expect(findRoom(index, 'ukiu8fi3')).toBeNull()
    })

    await it('says who and what when it is visible', async () => {
      const { name, txt } = advertisementOf(GAME, 4711, true)
      expect(name).toBe('New game')
      expect('room' in txt && [txt.room, txt.host, txt.project]).toStrictEqual(['ukiu8fi3', 'Mia Nguyen', 'New game'])
    })

    await it('says that a game is played, not built, listed or hidden', async () => {
      const played = { ...GAME, kind: 'play' as const }
      const { peers: _, ...listed } = advertisementOf(GAME, 4711, true).txt as SessionTxt
      expect(advertisementOf(played, 4711, true).txt).toStrictEqual({ ...listed, kind: 'play' })
      expect(advertisementOf(played, 4711, false).txt.kind).toBe('play')
    })

    await it('announces a renamed game again, under its new name', async () => {
      let called = 'New game'
      const said: string[] = []
      let running = 0
      const announced = announcer({ ...GAME, gameName: () => called }, 4711, () => ({
        publish: (ad) => {
          running++
          said.push('project' in ad.txt ? `${ad.name}/${ad.txt.project}` : ad.name)
        },
        close: () => running--,
      }))

      announced.setVisible(true)
      announced.renamed()
      called = 'Dragon isle'
      announced.renamed()

      expect(said).toStrictEqual(['New game/New game', 'Dragon isle/Dragon isle'])
      expect(running).toBe(1)
    })

    await it('says nothing new about a hidden game that is renamed', async () => {
      let called = 'New game'
      const said: string[] = []
      const announced = announcer({ ...GAME, gameName: () => called }, 4711, () => ({
        publish: (ad) => said.push(JSON.stringify(ad)),
        close: () => {},
      }))

      announced.setVisible(false)
      called = 'Dragon isle'
      announced.renamed()

      expect(said).toHaveLength(1)
      expect(said[0]).not.toContain('Dragon isle')
    })

    await it('gives away too little to work back to the code', async () => {
      expect(roomKey('ukiu8fi3')).toHaveLength(4)
      expect(roomPass('ukiu8fi3')).not.toContain(roomKey('ukiu8fi3'))
    })
  })
}
