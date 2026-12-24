/**
 * Two people and one sign: the words of a thing on a map are changed while
 * the other person does something else with that very thing.
 */

import { describe, expect, it } from '@gjsify/unit'
import {
  type ObjectPlacement,
  PlaceObjectCommand,
  RemoveObjectCommand,
  resolveText,
  textAt,
  withTextAt,
} from '@pixelrpg/engine'
import { DOM_AVAILABLE } from '@pixelrpg/engine/played-project'

import { type Rig, type Side, twoGames, wait } from './two-games.test-data.ts'

const settle = () => wait(20)
const LINES = ['inline', 'components', 0, 'lines'] as const

const SIGN = {
  id: 'sign',
  layerId: 'ground',
  tileX: 2,
  tileY: 2,
  inline: {
    id: 'sign',
    name: 'Sign',
    components: [{ type: 'dialogue', lines: ['Old mill', 'Beware'] }],
  },
} as unknown as ObjectPlacement

const sign = (side: Side) => side.map('room').objectPlacements?.find(({ id }) => id === 'sign')
const line = (side: Side, index = 0) => textAt(sign(side), [...LINES, index])
const at = (side: Side) => [sign(side)?.tileX, sign(side)?.tileY]

/** Write German words under the English ones, as the page does. */
const translate = (side: Side, words: string, index = 0) =>
  side.change('room', 'sign', (now) => {
    const path = [...LINES, index]
    return withTextAt(now, path, { en: resolveText(textAt(now, path), 'en', 'en'), de: words })
  })

/** What `Engine.movePlacement` and `Engine.removeObject` do once the layer allows it. */
const move = (side: Side, tileX: number, tileY: number) => {
  const now = sign(side)
  if (now) side.engine?.executeCommand(new PlaceObjectCommand({ placement: { ...now, tileX, tileY } }))
}
const remove = (side: Side) => {
  const placement = sign(side)
  if (placement) side.engine?.executeCommand(new RemoveObjectCommand({ placement }))
}

async function atTheSign(): Promise<Rig> {
  const rig = await twoGames()
  rig.host.map('room').objectPlacements?.push(structuredClone(SIGN))
  await rig.join()
  return rig
}

const same = ({ host, guest }: Rig) => expect(guest.digest('room')).toBe(host.digest('room'))

export default async () => {
  await describe('the words of a sign in a shared session', async () => {
    if (!DOM_AVAILABLE) return

    for (const [who, by, other] of [
      ['the guest', 'guest', 'host'],
      ['the host', 'host', 'guest'],
    ] as const) {
      await it(`${who} translates it on a closed map, and the other one gets it and saves it`, async () => {
        const rig = await atTheSign()
        expect(translate(rig[by], 'Alte Mühle')).toBe(true)
        await settle()
        for (const side of [rig.host, rig.guest]) {
          expect(line(side)).toStrictEqual({ en: 'Old mill', de: 'Alte Mühle' })
          expect(side.savedMaps).toStrictEqual(['room'])
        }
        same(rig)
        await rig.close()
      })

      await it(`${who} translates it on a closed map in the moment the other one moves it`, async () => {
        const rig = await atTheSign()
        await rig[other].openMap('room')
        translate(rig[by], 'Alte Mühle')
        move(rig[other], 4, 5)
        await settle()
        for (const side of [rig.host, rig.guest]) {
          expect(line(side)).toStrictEqual({ en: 'Old mill', de: 'Alte Mühle' })
          expect(at(side)).toStrictEqual([4, 5])
        }
        same(rig)
        await rig.close()
      })

      await it(`${who} takes the words back, and the move of the other one stays`, async () => {
        const rig = await atTheSign()
        await rig[other].openMap('room')
        const before = line(rig[by]) ?? ''
        translate(rig[by], 'Alte Mühle')
        await settle()
        move(rig[other], 4, 5)
        await settle()
        rig[by].change('room', 'sign', (now) => withTextAt(now, [...LINES, 0], before))
        await settle()
        for (const side of [rig.host, rig.guest]) {
          expect(line(side)).toBe('Old mill')
          expect(at(side)).toStrictEqual([4, 5])
        }
        same(rig)
        await rig.close()
      })

      await it(`the other one takes a move back, and the words of ${who} stay`, async () => {
        const rig = await atTheSign()
        await rig[other].openMap('room')
        move(rig[other], 4, 5)
        await settle()
        translate(rig[by], 'Alte Mühle')
        await settle()
        rig[other].engine?.undo()
        await settle()
        for (const side of [rig.host, rig.guest]) {
          expect(line(side)).toStrictEqual({ en: 'Old mill', de: 'Alte Mühle' })
          expect(at(side)).toStrictEqual([2, 2])
        }
        same(rig)
        await rig.close()
      })

      await it(`${who} translates it in the moment the other one deletes it, and it stays deleted`, async () => {
        const rig = await atTheSign()
        await rig[other].openMap('room')
        translate(rig[by], 'Alte Mühle')
        remove(rig[other])
        await settle()
        expect(sign(rig.host)).toBe(undefined)
        expect(sign(rig.guest)).toBe(undefined)
        same(rig)
        await rig.close()
      })
    }

    await it('two people translate two of its lines at once', async () => {
      const rig = await atTheSign()
      translate(rig.host, 'Alte Mühle')
      translate(rig.guest, 'Vorsicht', 1)
      await settle()
      for (const side of [rig.host, rig.guest]) {
        expect(line(side)).toStrictEqual({ en: 'Old mill', de: 'Alte Mühle' })
        expect(line(side, 1)).toStrictEqual({ en: 'Beware', de: 'Vorsicht' })
      }
      same(rig)
      await rig.close()
    })

    await it('counts on when an engine comes and goes between the edits', async () => {
      const rig = await atTheSign()
      const { host, guest } = rig
      translate(guest, 'A')
      await guest.openMap('cave')
      translate(guest, 'B')
      guest.paint(1, 1)
      await settle()
      guest.closeMap()
      translate(guest, 'C')
      await settle()
      expect(line(host)).toStrictEqual(line(guest))
      expect(line(host)).toStrictEqual({ en: 'Old mill', de: 'C' })
      expect(host.row('cave')).toStrictEqual({ 1: 1 })
      expect([host.differs, guest.differs]).toStrictEqual([0, 0])
      same(rig)
      await rig.close()
    })

    await it('is a step of the map when that map is open here', async () => {
      const rig = await atTheSign()
      const { host, guest } = rig
      await host.openMap('room')
      translate(host, 'Alte Mühle')
      await settle()
      expect(line(guest)).toStrictEqual({ en: 'Old mill', de: 'Alte Mühle' })
      host.engine?.undo()
      await settle()
      expect(line(host)).toBe('Old mill')
      expect(line(guest)).toBe('Old mill')
      same(rig)
      await rig.close()
    })

    await it('waits while the engine goes from one map to the other', async () => {
      const rig = await atTheSign()
      const { host, guest } = rig
      await host.openMap('cave')
      const going = host.switchMap('room')
      expect(translate(host, 'Alte Mühle')).toBe(true)
      await going
      await settle()
      for (const side of [host, guest]) expect(line(side)).toStrictEqual({ en: 'Old mill', de: 'Alte Mühle' })
      same(rig)
      await rig.close()
    })

    await it('goes into the map when nobody else is there', async () => {
      const rig = await twoGames()
      const { host } = rig
      host.map('room').objectPlacements?.push(structuredClone(SIGN))
      expect(translate(host, 'Alte Mühle')).toBe(true)
      expect(line(host)).toStrictEqual({ en: 'Old mill', de: 'Alte Mühle' })
      expect(host.savedMaps).toStrictEqual(['room'])
      expect(host.change('room', 'nobody', (now) => now)).toBe(false)
      expect(host.change('nowhere', 'sign', (now) => now)).toBe(false)
      await rig.close()
    })
  })
}
