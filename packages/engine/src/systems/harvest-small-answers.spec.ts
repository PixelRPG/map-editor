/**
 * Six small answers of "Runaway Harvest" to what somebody did: the feast
 * poster, the socks on the line, the mouse in the hollow tree, the town book,
 * the new picture and the new sign of the King. Each is a look that hangs on a
 * flag, so it is right after a load, for a guest and in a game saved before.
 */

import { describe, expect, it } from '@gjsify/unit'

import { EntityStatesComponent, PlacementIdComponent } from '../components/index.ts'
import { twoDevices } from '../play-line/two-devices.fixture.ts'
import { bakeTheCake, GAME, type Game, mendTheBridge } from '../utils/harvest-game.fixture.ts'
import { DOM_AVAILABLE, playthrough } from '../utils/shipped-game.fixture.ts'

const POSTER = ['p-poster-top', 'p-poster'] as const
const looks = (game: Game, ids: readonly string[]) => ids.map((id) => game.here.pictureOf(id))

export default async () => {
  if (!DOM_AVAILABLE) return

  await describe('Runaway Harvest: small answers', async () => {
    await it('hangs the socks on the line once the spoon is out of the pond, and leaves them there', async () => {
      const game = await playthrough(GAME, { locale: 'en' })
      const line = ['p-washing-1', 'p-washing-2']
      expect(looks(game, line)).toStrictEqual([4, 5])
      expect(game.talk('p-washing-1')).toStrictEqual(['An empty washing line. Today everybody has dry feet. So far.'])
      await bakeTheCake(game)
      if (game.mapId !== 'garden') await game.go('garden')
      // Granny has the spoon now, so it is in no bag any more.
      expect(game.has('big-spoon')).toBe(false)
      expect(looks(game, line)).toStrictEqual([12, 13])
      await game.saveAndLoad()
      expect(looks(game, line)).toStrictEqual([12, 13])
      expect(game.talk('p-washing-2')).toStrictEqual(['Drip, drip, drip. Those are the socks from the pond.'])
      game.here.dispose()
    })

    await it('colours each carrot of the poster in as it is found, in any order', async () => {
      const game = await playthrough(GAME, { locale: 'en' })
      await game.go('village')
      expect(looks(game, POSTER)).toStrictEqual([0, 8])
      const seen: unknown[] = []
      for (const [who, flag] of [
        ['p-tub', 'carrot-tub'],
        ['p-carrot-house', 'carrot-house'],
        ['p-barrel', 'carrot-barrel'],
        ['p-carrot-tree', 'carrot-tree'],
      ]) {
        game.talk(who)
        expect(game.flag(flag)).toBe(true)
        seen.push(looks(game, POSTER))
      }
      expect(seen).toStrictEqual([
        [0, 10],
        [2, 10],
        [2, 11],
        [3, 11],
      ])
      await game.saveAndLoad()
      expect(looks(game, POSTER)).toStrictEqual([3, 11])
      game.here.dispose()
    })

    await it('shows a guest the same poster, also one who comes later', async () => {
      const rig = await twoDevices(GAME, { mapId: 'village', at: { x: 16, y: 11 } })
      const early = rig.device()
      early.join()
      rig.played.talk('p-carrot-house')
      rig.rest()
      const late = rig.device()
      late.join()
      rig.rest()
      const seen = [rig.scene, early.stage?.scene, late.stage?.scene].map(
        (scene) =>
          scene?.world.entities
            .find((one) => one.get(PlacementIdComponent)?.id === 'p-poster-top')
            ?.get(EntityStatesComponent)?.activeStateId,
      )
      expect(seen).toStrictEqual(['right', 'right', 'right'])
      for (const one of [early, late]) rig.drop(one)
      rig.played.here.dispose()
    })

    await it('lets a mouse look out of the hollow tree once the beetle has carried the plank away', async () => {
      const game = await playthrough(GAME, { locale: 'en', mapId: 'forest', at: { x: 5, y: 26 } })
      expect(game.here.isThere('p-mouse')).toBe(false)
      game.here.remember({ 'forest-gate-open': true })
      await mendTheBridge(game)
      expect([game.here.isThere('p-mouse'), game.here.isThere('p-plank-hollow')]).toStrictEqual([true, false])
      expect(game.talk('p-mouse')[1]).toBe('And tell the beetle I am sorry. That was my nose.')
      game.here.dispose()
    })

    await it('writes the last deed into the town book, and keeps what was drawn', async () => {
      const game = await playthrough(GAME, { locale: 'en', mapId: 'town-hall', at: { x: 5, y: 7 } })
      const write = (flag?: string) => {
        if (flag) game.here.remember({ [flag]: true })
        const said = game.talk('p-town-book').at(-1)
        return [said, game.here.isThere('p-book-drawings') ? game.here.pictureOf('p-book-drawings') : null]
      }
      expect(write()).toStrictEqual(['You write: "Today I helped a lot."', null])
      expect(write('feast-cake-done')).toStrictEqual(['You write: "Today I got wet feet for a cake."', null])
      expect(write('hide-and-seek-done')[1]).toBe(16)
      expect(write('bridge-whole')[1]).toBe(17)
      expect(write('crown-given')).toStrictEqual([
        'You write: "Today I made friends with a king." And you draw a heart.',
        18,
      ])
      await game.saveAndLoad()
      expect(game.here.pictureOf('p-book-drawings')).toBe(18)
      game.here.dispose()
    })

    await it('has the King show himself as he is once he has his crown, in a game saved before as well', async () => {
      const hall = await playthrough(GAME, { locale: 'en', mapId: 'hall', at: { x: 9, y: 13 } })
      const picture = ['p-new-picture-1-1', 'p-new-picture-2-1', 'p-new-picture-1-2', 'p-new-picture-2-2']
      expect(picture.some(hall.here.isThere)).toBe(false)
      await hall.saveAndLoad(({ world }) => {
        Object.assign(world.flags, { 'king-met': true, 'king-splashed': true, 'peas-awake': true, 'king-fell': true })
        world.flags['crown-given'] = true
      })
      expect(picture.every(hall.here.isThere)).toBe(true)
      expect(hall.talk('p-picture-3')[0].startsWith('"The King, just right."')).toBe(true)
      hall.here.dispose()

      const glasshouse = await playthrough(GAME, { locale: 'en', mapId: 'glasshouse', at: { x: 15, y: 21 } })
      expect(glasshouse.talk('p-sign-king')[0].startsWith('House of the KING! No visitors.')).toBe(true)
      glasshouse.here.remember({ 'crown-given': true })
      expect(glasshouse.here.pictureOf('p-sign-king')).toBe(20)
      expect(glasshouse.talk('p-sign-king')[0].startsWith('House of the King. Visitors welcome!')).toBe(true)
      glasshouse.here.dispose()
    })
  })
}
