/** One drawing goes with all its tiles, and one Undo brings it back as it was. Needs GTK and a display. */

import { describe, expect, it } from '@gjsify/unit'
import { until } from '@pixelrpg/engine/until'

const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'

export default async () => {
  await describe('deleting what somebody drew', async () => {
    const probe = isGjs ? await import('./delete-drawing.probe.ts') : null
    if (!probe?.hasDisplay()) {
      await it.skip('needs GJS + a display: one drawing is deleted')
      return
    }
    const { openGraphics } = await import('./drawn-together.probe.ts')

    await it('takes a small one, and brings it back in its place', async () => {
      const game = await probe.gameToDeleteIn()
      const before = game.stored('own-drawings')
      const did = game.take('own-drawings', 0)
      expect(game.stored('own-drawings')?.sprites.map(({ id }) => id)).toStrictEqual([1])
      if (!did || !('offer' in did)) throw new Error('It was not deleted')
      expect(did.offer.left()).toBe(true)
      did.offer.undo()
      await until(() => game.stored('own-drawings')?.sprites.length === 2)
      expect(game.stored('own-drawings')).toStrictEqual(before)
      expect([game.red('own-drawings', 0), game.red('own-drawings', 1), did.offer.left()]).toStrictEqual([
        40,
        80,
        false,
      ])
    })

    await it('takes a large one whole, whichever tile of it is chosen, and leaves the one beside it', async () => {
      const game = await probe.gameToDeleteIn()
      const before = game.stored('own-pieces')
      const [tree, bench] = before?.pieces ?? []
      // It lies beside the tree, in the upper row.
      expect(bench).toStrictEqual({ col: 1, row: 0, columns: 2, rows: 1 })
      const ofBench = [1, 2]
      const did = game.take('own-pieces', ofBench[1])
      const left = game.stored('own-pieces')
      expect([left?.pieces, left?.sprites.some(({ id }) => ofBench.includes(id))]).toStrictEqual([[tree], false])
      if (!did || !('offer' in did)) throw new Error('It was not deleted')
      did.offer.undo()
      await until(() => game.stored('own-pieces')?.pieces.length === 2)
      const again = game.stored('own-pieces')
      expect(again?.pieces).toStrictEqual(before?.pieces)
      expect(again?.sprites.toSorted((a, b) => a.id - b.id)).toStrictEqual(
        before?.sprites.toSorted((a, b) => a.id - b.id),
      )
      expect(ofBench.map((id) => game.red('own-pieces', id))).toStrictEqual([200, 220])
    })

    await it('leaves one that something shows, and says where', async () => {
      const game = await probe.gameToDeleteIn()
      game.paint('own-pieces', 0)
      game.brushOf('own-drawings', 1)
      const users = (spriteSetId: string, spriteId: number) => {
        const did = game.take(spriteSetId, spriteId)
        return did && 'users' in did ? [did.users.maps.length, did.users.grounds] : null
      }
      const before = [game.stored('own-pieces'), game.stored('own-drawings')]
      // The tile on the map is the upper one of the tree, and asked is for the lower one.
      expect([users('own-pieces', 8), users('own-drawings', 1)]).toStrictEqual([
        [1, []],
        [0, ['Mud']],
      ])
      expect([game.stored('own-pieces'), game.stored('own-drawings')]).toStrictEqual(before)
    })

    await it('takes the sheet with the last one', async () => {
      const game = await probe.gameToDeleteIn()
      game.take('own-drawings', 0)
      const last = game.take('own-drawings', 1)
      expect(game.stored('own-drawings')).toBe(null)
      if (!last || !('offer' in last)) throw new Error('It was not deleted')
      last.offer.undo()
      await until(() => game.stored('own-drawings') !== null)
      expect(game.stored('own-drawings')?.sprites.map(({ id }) => id)).toStrictEqual([1])
    })

    await it('counts one that moves once, and takes its steps along', async () => {
      const game = await probe.gameToDeleteIn()
      const sheet = game.store.resource?.spriteSets.get('own-drawings')?.data
      if (!sheet) throw new Error('There is no sheet')
      const frames = [0, 1].map((spriteId) => ({ spriteId, duration: 200 }))
      Object.assign(sheet.sprites[0], { moves: { frames } })
      expect([0, 1].map((id) => probe.isStepOfAnother(sheet, id))).toStrictEqual([false, true])
      expect(probe.countDrawings('own-drawings', sheet)).toBe(1)
      const pieces = game.store.resource?.spriteSets.get('own-pieces')?.data
      expect(pieces && probe.countDrawings('own-pieces', pieces)).toBe(2)
      game.take('own-drawings', 0)
      expect(game.stored('own-drawings')).toBe(null)
    })

    await it('asks with the number before all of them go', async () => {
      expect(await probe.ask(4)).toStrictEqual({ heading: 'Delete all 4 pictures you drew?', isYes: true })
      expect((await probe.ask(1)).heading).toBe('Delete the picture you drew?')
    })

    await it('has its button at a drawing only, and the page goes on with what is left', async () => {
      const at = await openGraphics()
      at.choose('own-drawings')
      at.tap(1, 8)
      await until(() => at.open() === 'own-pieces' && at.picked() !== null && at.mayDelete())
      expect(at.mayDelete()).toBe(true)
      at.deletePicked()
      await until(() => at.shown().length === 1)
      expect([at.shown(), at.sheetsOfGame(), at.offers.length]).toStrictEqual([['1*'], ['own-drawings'], 1])
      expect(at.cards()[0]).toContain('2 pictures')
      // Nothing is chosen, or the next press would take another one.
      expect([at.picked(), at.mayDelete()]).toStrictEqual([null, false])
      at.offers[0].undo()
      await until(() => at.shown().length === 2)
      expect(at.sheetsOfGame().length).toBe(2)
      // A sheet that nobody drew.
      at.choose(at.cards()[1].split(' | ')[0])
      await until(() => at.shown().length === 1)
      at.tap(0, 0)
      await until(() => at.picked() !== null)
      expect(at.mayDelete()).toBe(false)
      at.close()
    })

    await it('says on the page where one is still used, and leaves it', async () => {
      const at = await openGraphics()
      at.paintMap('own-drawings', 0)
      at.tap(0, 0)
      await until(() => at.mayDelete())
      at.deletePicked()
      await until(() => at.question() !== null)
      expect(at.question()).toContain('Blank')
      expect([at.offers.length, at.shown()]).toStrictEqual([0, ['1*', '2']])
      at.close()
    })

    await it('closes the sheet of a phone with the picture, and not while it stays', async () => {
      const at = await openGraphics()
      at.makeNarrow()
      at.paintMap('own-drawings', 0)
      const takes = async (tile: number) => {
        at.tap(0, tile)
        await until(() => at.mayDelete() && at.isSheetOpen())
        const was = at.isSheetOpen()
        at.deletePicked()
        return [was, at.isSheetOpen(), at.offers.length]
      }
      expect(await takes(0)).toStrictEqual([true, true, 0])
      expect(await takes(1)).toStrictEqual([true, false, 1])
      at.close()
    })

    await it('closes the page with the last drawing of all', async () => {
      const at = await openGraphics()
      let isGone = false
      at.onGone(() => {
        isGone = true
      })
      // The two small ones, and then the large one is the first sheet.
      for (const tile of [0, 1, 0]) {
        const { length } = at.offers
        at.tap(0, tile)
        await until(() => at.mayDelete())
        at.deletePicked()
        await until(() => at.offers.length > length && !at.mayDelete() && at.isCalm())
        expect(isGone).toBe(length === 2)
      }
      at.close()
    })
  })
}
