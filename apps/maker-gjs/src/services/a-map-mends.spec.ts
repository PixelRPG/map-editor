import { describe, expect, it } from '@gjsify/unit'
import { CHANNEL_OP, MAP_COPY_KIND, MAP_WANTED_KIND, PaintCellsCommand, RenameLayerCommand } from '@pixelrpg/engine'
import { DOM_AVAILABLE } from '@pixelrpg/engine/played-project'
import { until } from '@pixelrpg/engine/until'

import { MapMender } from './collab-map-mend.ts'
import { CollabSession } from './collab-session.ts'
import { type Rig, type Side, twoGames, wait } from './two-games.test-data.ts'

const settle = () => wait(20)
const said = ({ host, guest }: Rig) => [host.differs, guest.differs]
const isSame = ({ host, guest }: Rig, mapId = 'room') => host.digest(mapId) === guest.digest(mapId)

/** Something no edit did, which is what the check is there for. */
function behindTheBack(side: Side, mapId = 'room', spriteId = 9): void {
  const at = { x: 5, y: 3, spriteSetId: 'terrain', spriteId }
  if (side.engine?.currentMapId === mapId) {
    const cell = { tileX: at.x, tileY: at.y, sprites: [{ spriteSetId: 'terrain', spriteId }], previousSprites: [] }
    // Only drawn, as in the middle of a stroke: no edit and no step.
    new PaintCellsCommand({ layerId: 'ground', cells: [cell] }).apply(side.engine.excalibur.currentScene)
    return
  }
  side.engine?.releaseMap(mapId)
  const [ground] = side.map(mapId).layers
  ground.sprites = [...(ground.sprites ?? []), at]
}

/** Counts what somebody is sent of a kind. */
function countOf({ session }: Side, kind: string): () => number {
  let count = 0
  session?.peer.events.on('op-received', ({ op }) => {
    if ((op as { kind?: string }).kind === kind) count++
  })
  return () => count
}

function rename({ engine }: Side, name: string): void {
  engine?.executeCommand(new RenameLayerCommand({ layerId: 'ground', name, previousName: 'Ground' }))
}

async function both(mapOfGuest: 'room' | 'cave' | null = 'room'): Promise<Rig> {
  const rig = await twoGames()
  await rig.host.openMap('room')
  await rig.join()
  if (mapOfGuest) await rig.guest.openMap(mapOfGuest)
  return rig
}

export default async () => {
  await describe('MapMender', async () => {
    const mender = (silenceMs = 1_000) => {
      const [asked, gaveUp]: [string[], string[]] = [[], []]
      let time = 0
      const mends = new MapMender(
        { ask: (id) => asked.push(id), gaveUp: (id) => gaveUp.push(id) },
        silenceMs,
        () => time,
      )
      const pass = (ms: number) => {
        time += ms
      }
      return { mends, asked, gaveUp, pass }
    }

    await it('asks once for a map, however often it is found to differ meanwhile', async () => {
      const { mends, asked } = mender()
      mends.mend('room')
      mends.mend('room')
      expect(asked).toStrictEqual(['room'])
      expect([mends.arrived('room'), mends.arrived('room')]).toStrictEqual([true, false])
      mends.close()
    })

    await it('gives up a map that differs a third time within ten minutes, and that one only', async () => {
      const { mends, asked, gaveUp, pass } = mender()
      for (let i = 0; i < 3; i++) {
        mends.mend('room')
        mends.arrived('room')
      }
      mends.mend('cave')
      mends.arrived('cave')
      expect([asked, gaveUp]).toStrictEqual([['room', 'room', 'cave'], ['room']])
      pass(11 * 60_000)
      mends.mend('room')
      expect(gaveUp.length).toBe(1)
      mends.close()
    })

    await it('waits as long as something comes, and no longer', async () => {
      const { mends, gaveUp } = mender(60)
      mends.mend('room')
      for (let i = 0; i < 6; i++) {
        await wait(20)
        mends.heard()
      }
      expect(gaveUp).toStrictEqual([])
      await until(() => gaveUp.length > 0)
      expect([gaveUp, mends.isWaiting]).toStrictEqual([['room'], false])
    })
  })

  await describe('a map that is not the same on both sides', async () => {
    if (!DOM_AVAILABLE) return
    // Each waits for the host to be quiet for three seconds, so they do it side by side.
    const cases = new Map<string, Promise<void>>()
    const start = (name: string, run: () => Promise<void>) => {
      const done = run()
      done.catch(() => {})
      cases.set(name, done)
    }

    for (const [where, mapOfGuest] of [
      ['open', 'room'],
      ['not open', 'cave'],
    ] as const) {
      start(`is mended without a word where it is ${where}`, async () => {
        const rig = await both(mapOfGuest)
        const { host, guest } = rig
        behindTheBack(guest)
        expect(isSame(rig)).toBe(false)
        host.paint(1, 1)
        await until(() => isSame(rig))
        expect(guest.row('room')).toStrictEqual({ 1: 1 })
        // What is on the canvas, not only what is in the data.
        host.paint(2, 2)
        await settle()
        expect([isSame(rig), said(rig)]).toStrictEqual([true, [0, 0]])
        await rig.close()
      })
    }

    start('keeps what both do while the copy is on its way', async () => {
      const rig = await both()
      const { host, guest } = rig
      behindTheBack(guest)
      const copies = countOf(guest, MAP_COPY_KIND)
      host.paint(1, 1)
      let go: (() => void) | null = null
      // As soon as the guest asks, both lines become slow.
      host.session?.peer.events.on('op-received', ({ op }) => {
        if ((op as { kind?: string }).kind !== MAP_WANTED_KIND || go) return
        const [ours, theirs] = [rig.hold('host'), rig.hold('guest')]
        go = () => {
          theirs()
          ours()
        }
      })
      await until(() => go !== null)
      await settle()
      host.paint(2, 2)
      guest.paint(2, 3)
      guest.paint(3, 4)
      rename(guest, 'Meadow')
      ;(go as unknown as () => void)()
      await until(() => copies() > 0)
      await settle()
      expect(guest.row('room')).toStrictEqual({ 1: 1, 2: 3, 3: 4 })
      expect([guest.layerName('room'), isSame(rig), said(rig)]).toStrictEqual(['Meadow', true, [0, 0]])
      // Once each, so that one undo takes one stroke back on both sides.
      guest.engine?.undo()
      guest.engine?.undo()
      guest.engine?.undo()
      await settle()
      expect(guest.row('room')).toStrictEqual({ 1: 1, 2: 2 })
      expect(isSame(rig)).toBe(true)
      await rig.close()
    })

    start('lets the guest undo what the host has too, and never lays an old tile back', async () => {
      const rig = await both()
      const { host, guest } = rig
      guest.paint(1, 1)
      guest.paint(1, 2, 1)
      await settle()
      const line = guest.pc.channels.find(({ label }) => label === CHANNEL_OP)
      if (!line) throw new Error('no line')
      const { send } = line
      line.send = () => {}
      rename(guest, 'Lost')
      guest.paint(1, 7, 2)
      line.send = send
      host.paint(1, 5, 2)
      await settle()
      guest.paint(3, 3)
      await until(() => isSame(rig))
      expect(guest.row('room')).toStrictEqual({ 1: 5, 3: 3 })
      const seen: object[] = []
      for (let step = 0; step < 6; step++) {
        guest.engine?.undo()
        await settle()
        expect(isSame(rig)).toBe(true)
        seen.push({ ...guest.row('room'), name: guest.layerName('room') })
      }
      const [name, tile] = ['Ground', { 1: 5 }]
      expect(seen).toStrictEqual(Array(6).fill({ ...tile, name }))
      host.engine?.undo()
      await settle()
      expect([guest.row('room'), isSame(rig)]).toStrictEqual([{}, true])
      expect(said(rig)).toStrictEqual([0, 0])
      await rig.close()
    })

    start('is said once it comes back again and again', async () => {
      const rig = await both()
      const { host, guest } = rig
      for (let round = 1; round <= 3; round++) {
        expect(said(rig)).toStrictEqual([0, 0])
        behindTheBack(guest, 'room', 9 + round)
        host.paint(round, 1)
        await until(() => isSame(rig) || said(rig)[1] > 0)
      }
      await settle()
      expect(said(rig)).toStrictEqual([1, 1])
      await rig.close()
    })

    start('is said at once where the host has an older app', async () => {
      const rig = await twoGames()
      const { host, guest } = rig
      const { capture } = CollabSession.prototype
      // Others play beside this one: only our host is the older app.
      CollabSession.prototype.capture = async function (this: CollabSession, link) {
        const copy = await capture.call(this, link)
        if (this === host.session) delete copy?.mends
        return copy
      }
      await host.openMap('room')
      await rig.join()
      behindTheBack(guest, 'cave')
      const wanted = countOf(host, MAP_WANTED_KIND)
      await host.switchMap('cave')
      host.paint(1, 1)
      await until(() => host.differs > 0 && guest.differs > 0)
      expect([said(rig), wanted()]).toStrictEqual([[1, 1], 0])
      await rig.close()
      CollabSession.prototype.capture = capture
    })

    for (const [name, done] of cases) await it(name, () => done, 20_000)
  })
}
