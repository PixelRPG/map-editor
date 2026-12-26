import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { describe, expect, it } from '@gjsify/unit'
import {
  type GameProjectResource,
  type LostEdit,
  type ObjectPlacement,
  type Operation,
  PaintCellsCommand,
  RemoveObjectCommand,
  RenameLayerCommand,
  type SpriteSetResource,
  tileHistoryOf,
} from '@pixelrpg/engine'
import { DOM_AVAILABLE } from '@pixelrpg/engine/played-project'

import { type Rig, type Side, stroke, twoGames, wait } from './two-games.test-data.ts'

const settle = () => wait(25)

/** A host and `friends` guests, all on one map. */
async function atTheTable(friends: number, seats = friends): Promise<Rig> {
  const rig = await twoGames({ friends, seats })
  await rig.host.openMap('room')
  for (const guest of rig.guests) {
    await rig.join(guest)
    await guest.openMap('room')
  }
  return rig
}

const everybody = ({ host, guests }: Rig) => [host, ...guests]
const rows = (rig: Rig) => everybody(rig).map((side) => side.row('room'))
const always = <T>(value: T, times: number) => Array.from({ length: times }, () => value)

/** What arrives at `side` from now on. */
function arrivals(side: Side): Operation[] {
  const all: Operation[] = []
  side.session?.peer.events.on('op-received', ({ op }) => all.push(op as Operation))
  return all
}

/** A stroke that knows what lay there before. */
function draw(side: Side, columns: readonly number[], sprite: number): void {
  const row = side.row('room')
  const cell = (id: number | undefined) => (id ? [{ spriteSetId: 'terrain', spriteId: id }] : [])
  const cells = columns.map((tileX) => ({ tileX, tileY: 0, sprites: cell(sprite), previousSprites: cell(row[tileX]) }))
  side.engine?.executeCommand(new PaintCellsCommand({ layerId: 'ground', cells }))
}

export default async () => {
  await describe('a host with several guests', async () => {
    if (!DOM_AVAILABLE) return

    await it('passes on what one does to all the others, once, and says whose it is', async () => {
      const rig = await atTheTable(3)
      const [tom, eva, ben] = rig.guests
      const heard = [tom, eva, ben].map(arrivals)
      tom.paint(2, 3)
      await settle()
      expect(rows(rig)).toStrictEqual(always({ 2: 3 }, 4))
      const edits = heard.map((ops) => ops.filter(({ kind }) => kind === stroke(0, 1).kind).map(({ by }) => by))
      expect(edits).toStrictEqual([[], ['peer-Tom'], ['peer-Tom']])
      rig.host.paint(4, 1)
      await settle()
      expect(rows(rig)).toStrictEqual(always({ 2: 3, 4: 1 }, 4))
      await rig.close()
    })

    await it('gives all of them one order when they paint one place at once', async () => {
      for (const slow of [0, 1]) {
        const rig = await atTheTable(2)
        const release = rig.hold('guest', rig.guests[slow])
        for (const [i, side] of everybody(rig).entries()) side.paint(1, i + 1)
        await settle()
        release()
        await settle()
        // Whoever reaches the host last lies on top.
        expect(rows(rig)).toStrictEqual(always({ 1: slow + 2 }, 3))
        await rig.close()
      }
    })

    await it('lets everybody undo their own, also what somebody new has only in the copy', async () => {
      const rig = await twoGames({ friends: 2 })
      const [tom, eva] = rig.guests
      await rig.host.openMap('room')
      await rig.join(tom)
      await tom.openMap('room')
      draw(rig.host, [0, 1, 2], 1)
      await settle()
      draw(tom, [1, 2, 3], 2)
      await settle()
      await rig.join(eva)
      await eva.openMap('room')
      expect(rows(rig)).toStrictEqual(always({ 0: 1, 1: 2, 2: 2, 3: 2 }, 3))
      draw(eva, [2], 3)
      await settle()
      tom.engine?.undo()
      await settle()
      expect(rows(rig)).toStrictEqual(always({ 0: 1, 1: 1, 2: 3 }, 3))
      eva.engine?.undo()
      rig.host.engine?.undo()
      await settle()
      expect(rows(rig)).toStrictEqual(always({}, 3))
      tom.engine?.redo()
      await settle()
      expect(rows(rig)).toStrictEqual(always({ 1: 2, 2: 2, 3: 2 }, 3))
      await rig.close()
    })

    await it('ends on one map after strokes, undos and new names in any order, somebody new among them', async () => {
      const rig = await twoGames({ friends: 3 })
      await rig.host.openMap('room')
      let seed = 11
      const pick = (below: number) => {
        seed = (seed * 1103515245 + 12345) % 2147483648
        return Math.floor((seed / 2147483648) * below)
      }
      const act = (side: Side) => {
        const what = pick(6)
        if (what < 2) side.engine?.undo()
        else if (what === 2) side.engine?.redo()
        else if (what === 3) {
          const previousName = side.layerName('room')
          const name = ['A', 'B', 'C'][pick(3)]
          side.engine?.executeCommand(new RenameLayerCommand({ layerId: 'ground', name, previousName }))
        } else draw(side, [[0], [1], [0, 1]][pick(3)], pick(4))
      }
      const here = [rig.host]
      const differing: number[] = []
      for (let round = 0; round < 60; round++) {
        const next = rig.guests[round / 10]
        if (next) {
          await rig.join(next)
          await next.openMap('room')
          here.push(next)
        }
        for (let i = 0; i < 8; i++) {
          act(here[pick(here.length)])
          if (pick(4) === 0) await wait()
        }
        await wait(4)
        const seen = here.map((side) => JSON.stringify([side.layerName('room'), side.row('room')]))
        if (new Set(seen).size > 1) differing.push(round)
      }
      expect(here.length).toBe(4)
      expect(differing).toStrictEqual([])
      await rig.close()
    })

    await it('gives a copy once a sheet that is just being read is there', async () => {
      const rig = await twoGames({ friends: 1 })
      const [host, id] = [rig.host.resource as GameProjectResource, 'late']
      const path = `spritesets/${id}.json`
      host.data.spriteSets.push({ id, type: 'spriteset', path, firstGid: 65536 })
      const data = {
        version: '1.0.0',
        id,
        name: 'Late',
        spriteWidth: 16,
        spriteHeight: 16,
        columns: 1,
        rows: 1,
        sprites: [],
      }
      setTimeout(() => host.spriteSets.set(id, { data } as unknown as SpriteSetResource), 120)
      await rig.join()
      const folder = rig.guest.resource?.path ?? ''
      expect(existsSync(join(dirname(folder), path))).toBe(true)
      await rig.close()
    })

    await it('goes on when one leaves or is gone, and only says who', async () => {
      for (const isKilled of [false, true]) {
        const rig = await atTheTable(2)
        const [tom, eva] = rig.guests
        const left: unknown[] = []
        rig.host.service.on('guest-left', ({ by, peerName }) => left.push([by, peerName]))
        const heard = arrivals(rig.host)
        tom.paint(5, 1)
        await settle()
        const isStillToms = () => tileHistoryOf(rig.host.map('room')).isShared(heard[0]?.edit ?? '', '')
        expect(isStillToms()).toBe(true)
        if (isKilled) tom.pc.channels[0].close()
        else void tom.service.leaveSession()
        await settle()
        expect(left).toStrictEqual([[isKilled ? 'lost' : 'peer', 'Tom']])
        expect(isStillToms()).toBe(false)
        expect([rig.host.ends, eva.ends]).toStrictEqual([[], []])
        expect(eva.session?.awareness.getPeers().map(({ peerId }) => peerId)).toStrictEqual(['peer-Mia'])
        eva.paint(3, 1)
        rig.host.paint(4, 2)
        await settle()
        expect([rig.host.row('room'), eva.row('room')]).toStrictEqual(always({ 3: 1, 4: 2, 5: 1 }, 2))
        // The last one: now the host is told as ever.
        void eva.service.leaveSession()
        await settle()
        expect(rig.host.ends).toStrictEqual([{ role: 'host', by: 'peer', peerName: 'Eva', goesOn: true }])
        expect(rig.host.service.getState().kind).toBe('hosting')
        await rig.close()
      }
    })

    await it('ends for everybody when the host goes', async () => {
      const rig = await atTheTable(2)
      await rig.host.service.leaveSession()
      await settle()
      expect(rig.guests.map(({ ends }) => ends.map(({ by, peerName }) => [by, peerName]))).toStrictEqual(
        always([['peer', 'Mia']], 2),
      )
      await rig.close()
    })

    await it('takes somebody back whose old line it still believes in', async () => {
      const rig = await atTheTable(2, 3)
      const [tom, eva] = rig.guests
      // Tom is gone, and the host heard nothing of it.
      for (const line of tom.pc.channels) {
        line.close = () => {}
        line.send = () => {}
      }
      const left: unknown[] = []
      rig.host.service.on('guest-left', (end) => left.push(end))
      await tom.service.leaveSession()
      rig.host.paint(0, 1)
      await settle()
      expect(rig.host.session?.size).toBe(2)
      await rig.join(tom)
      await tom.openMap('room')
      tom.paint(1, 2)
      await settle()
      expect([rig.host, tom, eva].map((side) => side.row('room'))).toStrictEqual(always({ 0: 1, 1: 2 }, 3))
      expect(rig.host.session?.size).toBe(2)
      await rig.close()
    })

    await it('shows everybody who else is there and where, also to the one who came last', async () => {
      const rig = await atTheTable(2)
      const [tom, eva] = rig.guests
      const names = (side: Side) =>
        (side.session?.awareness.getPeers() ?? []).map(({ info }) => info.displayName).sort()
      await settle()
      expect(everybody(rig).map(names)).toStrictEqual([
        ['Eva', 'Tom'],
        ['Eva', 'Mia'],
        ['Mia', 'Tom'],
      ])
      // All three wish for the same colour.
      const colours = everybody(rig).map(({ session }) => session?.awareness.localColour)
      expect(new Set(colours).size).toBe(3)
      expect(eva.session?.awareness.getPeer('peer-Tom')?.info.color).toBe(colours[1])
      tom.session?.awareness.sendCursor({ sceneId: 'room', x: 7, y: 8 })
      await settle()
      expect(eva.session?.awareness.getPeer('peer-Tom')?.cursor).toStrictEqual({ sceneId: 'room', x: 7, y: 8 })
      const pretended = { type: 'cursor', peerId: 'peer-Eva', cursor: { sceneId: 'room', x: 1, y: 1 } }
      tom.session?.peer.sendAwareness(pretended)
      await settle()
      expect(rig.host.session?.awareness.getPeer('peer-Eva')?.cursor ?? null).toBeNull()
      await rig.close()
    })

    await it('tells the guest whose work another guest took away, and nobody else', async () => {
      const rig = await atTheTable(2)
      const [tom, eva] = rig.guests
      const lost = new Map<string, LostEdit[]>(everybody(rig).map(({ name }) => [name, []]))
      for (const { name, session } of everybody(rig)) {
        if (session) session.onMapEditLost = (one) => lost.get(name)?.push(one)
      }
      const counter = eva.map('room').objectPlacements?.find(({ id }) => id === 'counter') as ObjectPlacement
      const release = rig.hold('host', eva)
      tom.change('room', 'counter', (now) => ({ ...now, name: 'Shop' }))
      await settle()
      eva.engine?.executeCommand(new RemoveObjectCommand({ placement: counter }))
      await settle()
      release()
      await settle()
      expect([...lost].map(([name, all]) => [name, all.length])).toStrictEqual([
        ['Mia', 0],
        ['Tom', 1],
        ['Eva', 0],
      ])
      await rig.close()
    })
  })
}
