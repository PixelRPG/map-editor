import { describe, expect, it } from '@gjsify/unit'
import { PaintCellsCommand, RenameLayerCommand } from '@pixelrpg/engine'
import { DOM_AVAILABLE } from '@pixelrpg/engine/played-project'

import { type Rig, type Side, twoGames, wait } from './two-games.test-data.ts'

const settle = () => wait(20)

/** Both on one map, with nothing on it. */
async function together(): Promise<Rig> {
  const rig = await twoGames()
  await rig.host.openMap('room')
  await rig.join()
  await rig.guest.openMap('room')
  return rig
}

/** What a stroke does: it knows what lay there before. */
function draw(side: Side, columns: readonly number[], sprite: number): void {
  const row = side.row('room')
  const cell = (id: number | undefined) => (id ? [{ spriteSetId: 'terrain', spriteId: id }] : [])
  const cells = columns.map((tileX) => ({
    tileX,
    tileY: 0,
    sprites: cell(sprite),
    previousSprites: cell(row[tileX]),
  }))
  side.engine?.executeCommand(new PaintCellsCommand({ layerId: 'ground', cells }))
}

const both = ({ host, guest }: Rig) => [host.row('room'), guest.row('room')]

function rename(side: Side, name: string): void {
  const previousName = side.layerName('room')
  side.engine?.executeCommand(new RenameLayerCommand({ layerId: 'ground', name, previousName }))
}

const names = ({ host, guest }: Rig) => [host.layerName('room'), guest.layerName('room')]

export default async () => {
  await describe('undo while two people draw on one map', async () => {
    if (!DOM_AVAILABLE) return

    await it('leaves what the friend drew on the stroke since', async () => {
      const rig = await together()
      draw(rig.host, [0, 1, 2, 3], 1)
      await settle()
      draw(rig.guest, [1, 2], 2)
      await settle()
      rig.host.engine?.undo()
      await settle()
      expect(both(rig)).toStrictEqual(Array(2).fill({ 1: 2, 2: 2 }))
      await rig.close()
    })

    await it('and so does redo', async () => {
      const rig = await together()
      draw(rig.host, [0, 1, 2], 1)
      rig.host.engine?.undo()
      await settle()
      draw(rig.guest, [1], 2)
      await settle()
      rig.host.engine?.redo()
      await settle()
      expect(both(rig)).toStrictEqual(Array(2).fill({ 0: 1, 1: 2, 2: 1 }))
      await rig.close()
    })

    await it('ends equal when it crosses a stroke of the friend, whoever undoes', async () => {
      for (const who of ['host', 'guest'] as const) {
        const rig = await together()
        const [me, friend] = [rig[who], rig[who === 'host' ? 'guest' : 'host']]
        draw(me, [0, 1, 2], 1)
        await settle()
        me.engine?.undo()
        draw(friend, [1], 2)
        await settle()
        expect(both(rig)).toStrictEqual(Array(2).fill({ 1: 2 }))
        me.engine?.redo()
        draw(friend, [2], 3)
        await settle()
        expect(both(rig)).toStrictEqual(Array(2).fill({ 0: 1, 1: 2, 2: 3 }))
        await rig.close()
      }
    })

    await it('ends equal when both undo in the same moment', async () => {
      const rig = await together()
      draw(rig.host, [0], 1)
      await settle()
      draw(rig.guest, [0], 2)
      await settle()
      rig.host.engine?.undo()
      rig.guest.engine?.undo()
      await settle()
      const [host, guest] = both(rig)
      expect(guest).toStrictEqual(host)
      await rig.close()
    })

    await it('leaves the name the friend gave the layer since', async () => {
      const rig = await together()
      rename(rig.host, 'Meadow')
      await settle()
      rename(rig.guest, 'Forest')
      await settle()
      rig.host.engine?.undo()
      await settle()
      expect(names(rig)).toStrictEqual(['Forest', 'Forest'])
      await rig.close()
    })

    await it('gives a layer one name when both undo theirs in the same moment', async () => {
      const rig = await together()
      rename(rig.host, 'Meadow')
      await settle()
      rename(rig.guest, 'Forest')
      await settle()
      rig.host.engine?.undo()
      rig.guest.engine?.undo()
      await settle()
      const [host, guest] = names(rig)
      expect(guest).toBe(host)
      await rig.close()
    })

    await it('knows after a visit elsewhere what it may still take back', async () => {
      const rig = await together()
      draw(rig.guest, [0, 1], 1)
      await settle()
      rig.guest.closeMap()
      draw(rig.host, [1], 2)
      await settle()
      await rig.guest.openMap('room')
      expect(rig.guest.engine?.undo()).toBe(true)
      await settle()
      expect(both(rig)).toStrictEqual(Array(2).fill({ 1: 2 }))
      await rig.close()
    })

    await it('ends equal in any order of strokes, undos and redos', async () => {
      const rig = await together()
      let seed = 7
      const pick = (below: number) => {
        seed = (seed * 1103515245 + 12345) % 2147483648
        return Math.floor((seed / 2147483648) * below)
      }
      const act = (side: Side) => {
        const what = pick(6)
        if (what < 2) side.engine?.undo()
        else if (what === 2) side.engine?.redo()
        else if (what === 3) rename(side, ['A', 'B', 'C'][pick(3)])
        else draw(side, [[0], [1], [0, 1]][pick(3)], pick(4))
      }
      const differing: number[] = []
      for (let round = 0; round < 200; round++) {
        for (let i = 0; i < 6; i++) {
          act(pick(2) ? rig.host : rig.guest)
          if (pick(4) === 0) await wait()
        }
        await wait(2)
        const [host, guest] = both(rig)
        const [hostName, guestName] = names(rig)
        if (hostName !== guestName || JSON.stringify(host) !== JSON.stringify(guest)) differing.push(round)
      }
      expect(differing).toStrictEqual([])
      await rig.close()
    })
  })
}
