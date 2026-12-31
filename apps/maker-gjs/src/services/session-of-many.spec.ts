import { existsSync, readdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { describe, expect, it } from '@gjsify/unit'
import {
  AddLayerCommand,
  ASSISTANT_PEER_ID,
  CHANNEL_AWARENESS,
  CHANNEL_OP,
  type GameProjectResource,
  type JoinProblem,
  type LostEdit,
  type ObjectPlacement,
  type Operation,
  packHistory,
  PROJECT_SNAPSHOT_VERSION,
  PaintCellsCommand,
  PlaceObjectCommand,
  RemoveObjectCommand,
  RenameLayerCommand,
  ResizeMapCommand,
  type SpriteSetResource,
  tileHistoryOf,
} from '@pixelrpg/engine'
import { DOM_AVAILABLE } from '@pixelrpg/engine/played-project'
import { until } from '@pixelrpg/engine/until'

import type { LoadedProject } from './project-loader.ts'
import { ProjectStore } from './project-store.ts'
import type { ProjectStoreIo } from './project-store-persistence.ts'
import { type Rig, type Side, stroke, twoGames, wait } from './two-games.test-data.ts'

const settle = () => wait(25)
/** To be sure that nobody is there takes some beats. */
const PROVING = { timeout: 60_000 }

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

/** `guest` asks to join, hears that it cannot, and has no copy of the game. An app from before 14 does not look why. */
async function expectTurnedAway(rig: Rig, guest: Side, why: JoinProblem = 'other-version'): Promise<void> {
  await rig.startJoin(guest)
  rig.connect(guest)
  await until(() => rig.joinProblem() !== null)
  expect(rig.joinProblem()).toBe(why)
  expect(guest.service.getState().kind).toBe('idle')
  expect(guest.resource).toBeNull()
  expect(readdirSync(guest.copiesFolder)).toStrictEqual([])
  // The host waits until they have hung up.
  await wait(20)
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

/** Everybody has a real project store, which writes nothing. */
async function withStores(friends: number): Promise<{ rig: Rig; stores: ProjectStore[] }> {
  const io = {
    pathInFolder: (folder: string, path: string) => folder + path,
    writeText: () => true,
    remove: () => true,
    exists: () => false,
    readInFolder: () => null,
  } as unknown as ProjectStoreIo
  const rig = await twoGames({ friends })
  const stores = new Map<Side, ProjectStore>()
  for (const side of everybody(rig)) {
    side.attach = (session) => {
      const store = stores.get(side) ?? new ProjectStore(io)
      if (!stores.has(side)) {
        store.setProject({ resource: side.resource, editHistories: side.histories } as unknown as LoadedProject)
      }
      stores.set(side, store)
      store.setCollabSession(session)
    }
  }
  for (const guest of rig.guests) await rig.join(guest)
  await settle()
  return { rig, stores: everybody(rig).map((side) => stores.get(side) as ProjectStore) }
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
        const isStillToms = () => tileHistoryOf(rig.host.map('room')).knows(heard[0]?.edit ?? '')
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

    await it('gives a map grown again the same cells for everybody after somebody left', async () => {
      const rig = await atTheTable(3)
      const [tom, eva, ben] = rig.guests
      const { columns, rows: height } = rig.host.map('room')
      const map = tom.engine?.gameProjectResource?.getMapResource('room')
      if (!map) throw new Error('Tom has no map')
      tom.engine?.executeCommand(ResizeMapCommand.of(map, { columns: columns + 1, rows: height }))
      // A cell somebody has painted, so that the new ground has a place among the edits there.
      tom.paint(columns, 1)
      for (let i = 0; i < 2; i++) tom.engine?.undo()
      tom.engine?.redo()
      await settle()
      // Tom takes the room back while Ben's stroke is on its way to him.
      const letGo = rig.hold('host', tom)
      ben.paint(columns, 2)
      await settle()
      tom.engine?.undo()
      await settle()
      letGo()
      await settle()
      expect(everybody(rig).map((side) => side.map('room').columns)).toStrictEqual(always(columns, 4))
      void ben.service.leaveSession()
      await settle()
      tom.engine?.redo()
      await settle()
      expect([rig.host, tom, eva].map((side) => side.row('room')[columns])).toStrictEqual(always(2, 3))
      await rig.close()
    })

    await it('keeps the new ground over an old stroke that is undone, also for who came after the stroke', async () => {
      const rig = await twoGames({ friends: 2 })
      const [tom, eva] = rig.guests
      const { columns, rows: height } = rig.host.map('room')
      const last = columns - 1
      const resize = (to: number) => rig.host.resize('room', { columns: to, rows: height })
      await rig.host.openMap('room')
      await rig.join(tom)
      await tom.openMap('room')
      for (const sprite of [1, 2]) tom.paint(last, sprite, sprite - 1)
      await settle()
      await rig.join(eva)
      await eva.openMap('room')
      resize(last)
      resize(columns)
      await settle()
      expect(rows(rig)).toStrictEqual(always({}, 3))
      tom.engine?.undo()
      await settle()
      expect(rows(rig)).toStrictEqual(always({}, 3))
      eva.paint(last, 3)
      await settle()
      expect(rows(rig)).toStrictEqual(always({ [last]: 3 }, 3))
      eva.engine?.undo()
      tom.engine?.redo()
      await settle()
      expect(rows(rig)).toStrictEqual(always({}, 3))
      await rig.close()
    })

    await it('has a new size where the host has it, also when it can not be undone any more', async () => {
      const rig = await atTheTable(1)
      const [tom] = rig.guests
      const { columns, rows: height } = rig.host.map('room')
      const last = columns - 1
      const resize = (side: Side, by: { left?: number; right: number }) =>
        side.resize('room', {
          columns: columns + by.right - (by.left ?? 0),
          rows: height,
          origin: { x: by.left ?? 0, y: 0 },
        })
      tom.paint(last, 2)
      await settle()
      resize(rig.host, { right: -1 })
      await settle()
      // The new ground lies on the old stroke. Tom takes it back, and with the next step gives it up.
      resize(tom, { right: 0 })
      await settle()
      const letGo = rig.hold('guest')
      tom.engine?.undo()
      tom.paint(0, 1)
      // It crosses this, and so the undo finds that edge moved and leaves it.
      resize(rig.host, { right: 1 })
      await settle()
      letGo()
      await settle()
      expect(rows(rig)).toStrictEqual(always({ 0: 1 }, 2))
      await rig.close()
    })

    await it('brings no old stroke up with a cut that is taken back, where the cut had taken nothing', async () => {
      const rig = await twoGames({ friends: 2 })
      const [tom, eva] = rig.guests
      const { columns, rows: height } = rig.host.map('room')
      const resize = (side: Side, bounds: { columns: number; rows: number; origin?: { x: number; y: number } }) =>
        side.resize('room', bounds)
      await rig.host.openMap('room')
      await rig.join(tom)
      await tom.openMap('room')
      // Painted while it was being cut off, so only who was there then knows of it.
      tom.paint(columns, 2)
      await settle()
      await rig.join(eva)
      await eva.openMap('room')
      const cut = resize(rig.host, { columns, rows: height - 1, origin: { x: 0, y: 1 } })
      resize(tom, { columns: columns + 1, rows: height - 1, origin: { x: 0, y: 1 } })
      await settle()
      if (cut) rig.host.undoResize('room', cut)
      rig.host.engine?.undo()
      await settle()
      expect(rows(rig)).toStrictEqual(always({}, 3))
      await rig.close()
    })

    await it('remembers an undo on cells that are cut off, also for who came after the stroke', async () => {
      const rig = await twoGames({ friends: 2 })
      const [tom, eva] = rig.guests
      const { columns, rows: height } = rig.host.map('room')
      await rig.host.openMap('room')
      await rig.join(tom)
      await tom.openMap('room')
      tom.paint(columns - 1, 2)
      await settle()
      await rig.join(eva)
      await eva.openMap('room')
      eva.resize('room', { columns: columns - 1, rows: height })
      await settle()
      tom.engine?.undo()
      await settle()
      eva.engine?.undo()
      await settle()
      expect(rows(rig)).toStrictEqual(always({}, 3))
      await rig.close()
    })

    await it('lays new ground on a stroke when it comes there again, also where it had been here alone', async () => {
      const rig = await atTheTable(1)
      const [tom] = rig.guests
      const { columns, rows: height } = rig.host.map('room')
      const resize = (side: Side, to: number) => side.resize('room', { columns: to, rows: height })
      // Both make the map bigger. The host is first, so Tom's size adds only the last column there.
      const letGo = rig.hold('guest')
      resize(tom, columns + 2)
      resize(rig.host, columns + 1)
      await settle()
      letGo()
      await settle()
      rig.host.paint(columns, 2)
      resize(rig.host, columns)
      await settle()
      tom.engine?.undo()
      tom.engine?.redo()
      await settle()
      expect(rows(rig)).toStrictEqual(always({}, 2))
      await rig.close()
    })

    await it('brings back what a cut took, also where somebody has painted on new ground meanwhile', async () => {
      const rig = await twoGames({ friends: 1 })
      const [tom] = rig.guests
      const map = rig.host.map('room')
      const { columns, rows: height } = map
      const last = columns - 1
      const size = (to: number) => ({ columns: to, rows: height })
      // Nobody painted it: it came with the map.
      map.layers[0].sprites = [{ x: last, y: 0, spriteSetId: 'terrain', spriteId: 2 }]
      await rig.host.openMap('room')
      await rig.join(tom)
      await tom.openMap('room')
      rig.host.resize('room', size(last))
      await settle()
      tom.resize('room', size(columns))
      await settle()
      tom.paint(last, 3)
      await settle()
      for (const step of ['undo', 'undo', 'redo', 'undo'] as const) {
        tom.engine?.[step]()
        await settle()
      }
      rig.host.engine?.undo()
      await settle()
      expect(rows(rig)).toStrictEqual(always({ [last]: 2 }, 2))
      await rig.close()
    })

    await it('does an old size again below what is painted on it, also for who came after it', async () => {
      const rig = await twoGames({ friends: 2 })
      const [tom, eva] = rig.guests
      const { columns, rows: height } = rig.host.map('room')
      const resize = (side: Side, to: number) => side.resize('room', { columns: to, rows: height })
      await rig.host.openMap('room')
      await rig.join(tom)
      await tom.openMap('room')
      resize(tom, columns + 1)
      await settle()
      await rig.join(eva)
      await eva.openMap('room')
      rig.host.paint(columns, 2)
      resize(rig.host, columns)
      await settle()
      // The edge is where Tom's undo wants it, so that moves nothing.
      tom.engine?.undo()
      await settle()
      tom.engine?.redo()
      await settle()
      expect(rows(rig)).toStrictEqual(always({ [columns]: 2 }, 3))
      await rig.close()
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
      // The table is full, too: his old line takes his place.
      const rig = await atTheTable(2)
      const [tom, eva] = rig.guests
      // Tom is gone, and the host heard nothing of it.
      rig.silence(tom)
      const left: unknown[] = []
      rig.host.service.on('guest-left', (end) => left.push(end))
      await tom.service.leaveSession()
      rig.host.paint(0, 1)
      await settle()
      expect(rig.host.session?.size).toBe(2)
      // Finding out who is silent takes longer than a handshake may take here.
      await rig.host.session?.hasSilentLine()
      await wait(300)
      expect(rig.host.session?.size).toBe(2)
      await rig.join(tom)
      await tom.openMap('room')
      tom.paint(1, 2)
      await settle()
      expect([rig.host, tom, eva].map((side) => side.row('room'))).toStrictEqual(always({ 0: 1, 1: 2 }, 3))
      expect(rig.host.session?.size).toBe(2)
      await rig.close()
    })

    for (const seats of [2, 3]) {
      const table = seats === 2 ? 'full table' : 'table with a free place'
      await it(`takes somebody back who left just now, at a ${table}`, async () => {
        const rig = await atTheTable(2, seats)
        const [tom, eva] = rig.guests
        const signsOfLife = [rig.signOfLife(tom), rig.signOfLife(eva)]
        // The goodbye is still on its way when he is at the door again, and a sign of life from before it comes in.
        const letGo = rig.hold('guest', tom)
        await tom.service.leaveSession()
        const joining = rig.join(tom)
        for (let i = 0; i < 12; i++) {
          await wait(20)
          for (const send of signsOfLife) send()
        }
        letGo()
        await joining
        await tom.openMap('room')
        tom.paint(1, 2)
        await settle()
        expect([rig.host, eva].map((side) => side.row('room'))).toStrictEqual(always({ 1: 2 }, 2))
        expect(rig.host.session?.size).toBe(2)
        await rig.close()
      })
    }

    await it('lets somebody who comes back undo nothing from before', async () => {
      const rig = await atTheTable(2)
      const [tom, eva] = rig.guests
      tom.paint(1, 2)
      await settle()
      await tom.service.leaveSession()
      tom.closeMap()
      await settle()
      await rig.join(tom)
      await tom.openMap('room')
      expect(tom.engine?.undo()).toBe(false)
      await settle()
      expect([rig.host, eva, tom].map((side) => side.row('room'))).toStrictEqual(always({ 1: 2 }, 3))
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

    await it('lets nobody take the name of somebody who is still there', async () => {
      const rig = await atTheTable(2, 3)
      const [tom, eva, ben] = rig.guests
      const heard = arrivals(eva)
      // Tom writes Eva's name on an edit of his.
      const op = { kind: 'tile.cells', peerId: 'peer-Eva', seq: 0, mapId: 'room', direction: 'apply' }
      const payload = { layerId: 'ground', cells: [{ tileX: 0, tileY: 0, sprites: [], previousSprites: [] }] }
      tom.session?.peer.sendOp({ ...op, payload })
      await settle()
      expect(heard.map(({ by }) => by)).toStrictEqual(['peer-Tom'])
      expect(ben).toBe(undefined)
      await rig.close()

      const other = await twoGames({ friends: 2, seats: 2 })
      const [real, pretender] = other.guests
      await other.join(real)
      Object.assign(pretender.service, { peerId: 'peer-Tom' })
      let isIn = false
      other.join(pretender).then(
        () => (isIn = true),
        () => {},
      )
      await until(() => other.host.session?.size === 2)
      expect(other.host.session?.size).toBe(2)
      await until(() => other.host.session?.size === 1)
      expect(isIn).toBe(false)
      expect([real.session?.isConnected(), other.host.session?.size]).toStrictEqual([true, 1])
      // Nor as the host or an assistant.
      for (const peerId of ['peer-Mia', ASSISTANT_PEER_ID]) {
        Object.assign(pretender.service, { peerId })
        await other.join(pretender).catch(() => {})
        expect([other.host.session?.size, pretender.session]).toStrictEqual([1, null])
      }
      await other.close()
    })

    await it('takes nothing from somebody who comes as the host or an assistant, the first word included', async () => {
      const rig = await twoGames({ friends: 2, seats: 2 })
      const { host, guests } = rig
      await rig.join(guests[0])
      const before = host.pc
      void rig.startJoin(guests[1])
      await until(() => host.pc !== before)
      const line = (name: string) => host.pc.channels.find(({ label }) => label === name)
      await until(() => !!line(CHANNEL_OP)?.onmessage)
      const helper = () => host.session?.awareness.getPeer(ASSISTANT_PEER_ID)?.info.displayName ?? null
      const info = { displayName: 'Nobodys', color: '#9141ac' }
      line(CHANNEL_AWARENESS)?.deliver({ type: 'presence', info, peerId: ASSISTANT_PEER_ID })
      // On the way in: nobody hears of them before they are let in.
      expect([host.session?.size, helper()]).toStrictEqual([2, null])
      const payload = { playerActorId: null }
      line(CHANNEL_OP)?.deliver({ kind: '__project/player.set', payload, seq: 0, peerId: ASSISTANT_PEER_ID })
      await settle()
      expect([host.session?.size, helper()]).toStrictEqual([1, null])
      expect(host.projectOps).toStrictEqual([])
      await rig.close()
    })

    await it(
      'keeps one of two who come under the name of somebody who is silent',
      async () => {
        const rig = await twoGames({ friends: 3, seats: 3 })
        const [tom, eva, ben] = rig.guests
        await rig.join(tom)
        rig.silence(tom)
        for (const { service } of [eva, ben]) Object.assign(service, { peerId: 'peer-Tom' })
        await Promise.allSettled([rig.join(eva), wait(20).then(() => rig.join(ben))])
        await until(() => rig.host.session?.size === 1)
        expect(rig.host.session?.size).toBe(1)
        await rig.close()
      },
      PROVING,
    )

    await it('leaves nothing of the last guest in the history of a map', async () => {
      const rig = await atTheTable(1)
      const heard = arrivals(rig.host)
      rig.guest.paint(5, 1)
      await settle()
      const isShared = () => tileHistoryOf(rig.host.map('room')).knows(heard[0]?.edit ?? '')
      expect(isShared()).toBe(true)
      void rig.guest.service.leaveSession()
      await settle()
      expect(isShared()).toBe(false)
      await rig.close()
    })

    await it('forgets the assistant of who leaves, and not the one of somebody else', async () => {
      const rig = await twoGames({ friends: 3 })
      const [tom, eva, ben] = rig.guests
      await rig.join(tom)
      await rig.join(eva)
      const helper = (side: Side, displayName: string) =>
        side.session?.awareness.relay({
          type: 'presence',
          peerId: ASSISTANT_PEER_ID,
          info: { displayName, color: '#9141ac' },
        })
      const seen = (side: Side) => side.session?.awareness.getPeer(ASSISTANT_PEER_ID)?.info.displayName ?? null
      helper(tom, 'Toms')
      helper(eva, 'Evas')
      await settle()
      void tom.service.leaveSession()
      await settle()
      expect([rig.host, eva].map(seen)).toStrictEqual(['Evas', null])
      await rig.join(ben)
      await settle()
      expect(seen(ben)).toBe('Evas')
      void eva.service.leaveSession()
      await settle()
      expect([rig.host, ben].map(seen)).toStrictEqual([null, null])
      await rig.close()
    })

    await it('is open for the next one while somebody is on the way in and the last one goes', async () => {
      for (const doesArrive of [true, false]) {
        const rig = await twoGames({ friends: 2 })
        const [tom, eva] = rig.guests
        await rig.join(tom)
        await rig.startJoin(eva)
        void tom.service.leaveSession()
        await settle()
        expect(rig.host.service.getState().kind).toBe('hosting')
        expect(rig.host.ends).toStrictEqual([{ role: 'host', by: 'peer', peerName: 'Tom', goesOn: true }])
        if (doesArrive) {
          rig.connect(eva)
          await until(() => !!eva.session)
          await Promise.all([rig.host, eva].map((side) => side.openMap('room')))
          rig.host.paint(2, 3)
          await settle()
          expect(eva.row('room')).toStrictEqual({ 2: 3 })
        } else {
          rig.hangUp(1006)
          await settle()
          expect(rig.host.service.getState().kind).toBe('hosting')
          await rig.join(tom)
          expect(rig.host.session?.size).toBe(1)
        }
        await rig.close()
      }
    })

    await it('lets go of a guest who does not keep up, and tells everybody', async () => {
      const rig = await atTheTable(2)
      const [tom, eva] = rig.guests
      const left: unknown[] = []
      rig.host.service.on('guest-left', ({ by, peerName }) => left.push([by, peerName]))
      const peer = rig.host.session?.peer as unknown as {
        pulse: { beat(): void }
        opChannel: { bufferedAmount: number }
      }
      const beats = (count: number, waits: number) => {
        for (let i = 0; i < count; i++) {
          peer.opChannel.bufferedAmount = waits
          peer.pulse.beat()
        }
      }
      // A big game on its way gets less, however slowly.
      for (let i = 60; i > 20; i--) beats(1, i * 1024 * 1024)
      beats(14, 20 * 1024 * 1024)
      beats(5, 1024)
      await settle()
      expect(left).toStrictEqual([])
      beats(17, 20 * 1024 * 1024)
      await settle()
      expect(left).toStrictEqual([['slow', 'Tom']])
      expect(tom.ends.map(({ by, peerName }) => [by, peerName])).toStrictEqual([['slow', 'Mia']])
      rig.host.paint(1, 1)
      await settle()
      expect(eva.row('room')).toStrictEqual({ 1: 1 })
      await rig.join(tom)
      expect(rig.host.session?.size).toBe(2)
      await rig.close()
    })

    await it('turns away one too many while everybody is there, and says why', async () => {
      const rig = await twoGames({ friends: 3, seats: 2 })
      const [tom, eva, ben] = rig.guests
      await rig.join(tom)
      await rig.join(eva)
      await rig.join(ben).catch(() => {})
      expect(rig.joinProblem()).toBe('full')
      expect(rig.host.session?.size).toBe(2)
      expect(rig.host.guestsFailed).toBe(0)
      void tom.service.leaveSession()
      await settle()
      await rig.join(ben)
      expect(rig.host.session?.size).toBe(2)
      await rig.close()
    })

    for (const version of [PROJECT_SNAPSHOT_VERSION - 1, PROJECT_SNAPSHOT_VERSION + 1, undefined]) {
      const why = version === PROJECT_SNAPSHOT_VERSION + 1 ? 'other-version' : 'failed'
      await it(`lets nobody in whose app says version ${version}: both hear it, the others notice nothing`, async () => {
        const rig = await twoGames({ friends: 2 })
        const { host, guests } = rig
        const [tom, eva] = guests
        tom.speaksVersion = version
        const digest = host.digest('room')
        // First alone with them: the room stays open, and nobody was here.
        await expectTurnedAway(rig, tom, why)
        expect(host.service.getState().kind).toBe('hosting')
        expect(host.guestProblems).toStrictEqual(['other-version'])

        // Then with somebody in the game, who draws meanwhile.
        await host.openMap('room')
        await rig.join(eva)
        await eva.openMap('room')
        const heard: unknown[] = []
        for (const side of [host, eva]) {
          side.session?.on('guest-left', (left) => heard.push(left))
          side.session?.awareness.on('peer-changed', ({ peerId }) => heard.push(peerId))
        }
        const turnedAway = expectTurnedAway(rig, tom, why)
        draw(eva, [2], 3)
        await turnedAway
        await settle()
        expect(host.guestProblems).toStrictEqual(['other-version', 'other-version'])
        expect(heard.filter((one) => one !== 'peer-Eva' && one !== 'peer-Mia')).toStrictEqual([])
        expect([host.row('room')[2], eva.row('room')[2]]).toStrictEqual([3, 3])
        eva.engine?.undo()
        await settle()
        expect([host.digest('room'), eva.digest('room')]).toStrictEqual([digest, digest])
        expect([host.ends, eva.ends]).toStrictEqual([[], []])

        // With the same version they get in.
        tom.speaksVersion = false
        await rig.join(tom)
        expect(tom.digest('room')).toBe(digest)
        await rig.close()
      })
    }

    await it('copies the game only once the session is there, also for who asks early', async () => {
      const rig = await twoGames()
      const { host, guest } = rig
      const order: string[] = []
      host.service.on('state-changed', () => order.push(host.service.getState().kind))
      await rig.startJoin()
      rig.connect(guest, 100)
      const line = host.pc.channels.find(({ label }) => label === CHANNEL_OP)
      if (!line) throw new Error('no line')
      const { send } = line
      line.send = (message) => {
        if (String(message).includes('snapshot-chunk') && order[order.length - 1] !== 'copy') order.push('copy')
        send.call(line, message)
      }
      await until(() => !!guest.session)
      expect(order).toStrictEqual(['connected', 'copy'])
      await rig.close()
    })

    await it('joins no game of a host with another version, and leaves nothing of it on the disk', async () => {
      const rig = await twoGames()
      rig.host.speaksVersion = PROJECT_SNAPSHOT_VERSION - 1
      await expectTurnedAway(rig, rig.guest)
      await settle()
      expect(rig.host.service.getState().kind).toBe('hosting')
      await rig.close()
    })

    await it('names who did it, on every side', async () => {
      const rig = await atTheTable(2)
      const [tom, eva] = rig.guests
      const said: unknown[] = []
      for (const { name, session } of everybody(rig)) {
        expect(session?.peerName).toBe(null)
        if (session) session.onProjectOpReceived = () => said.push([name, session.peerName])
        if (session) session.onMapWrittenOver = () => said.push([name, session.peerName])
      }
      const knowingly = tom.session as { isWritingOver: (() => boolean) | null }
      knowingly.isWritingOver = () => true
      tom.engine?.executeCommand(new RenameLayerCommand({ layerId: 'ground', name: 'Up', previousName: 'Ground' }))
      await settle()
      expect(said).toStrictEqual([
        ['Mia', 'Tom'],
        ['Eva', 'Tom'],
      ])
      expect(eva.session?.peerName).toBe(null)
      await rig.close()
    })

    /** Mia makes something with `make`, Tom works on it with `work` and takes that back, Mia takes hers back; then Eva joins. */
    async function takenBeforeEvaJoins(make: (mia: Side) => void, work: (tom: Side) => void): Promise<Rig> {
      const rig = await twoGames({ friends: 2 })
      const [tom, eva] = rig.guests
      await rig.host.openMap('room')
      await rig.join(tom)
      await tom.openMap('room')
      make(rig.host)
      await settle()
      work(tom)
      await settle()
      tom.engine?.undo()
      await settle()
      rig.host.engine?.undo()
      await settle()
      await rig.join(eva)
      return rig
    }

    for (const isOpen of [true, false]) {
      const where = isOpen ? 'the map in front of them' : 'another page open'

      await it(`gives somebody new with ${where} the thing that comes back`, async () => {
        const chest: ObjectPlacement = { id: 'chest', defId: 'sign', layerId: 'ground', tileX: 1, tileY: 1 }
        const rig = await takenBeforeEvaJoins(
          (mia) => mia.engine?.executeCommand(new PlaceObjectCommand({ placement: chest })),
          (tom) => tom.change('room', 'chest', (now) => ({ ...now, tileX: 3 })),
        )
        const [tom, eva] = rig.guests
        if (isOpen) await eva.openMap('room')
        tom.engine?.redo()
        await settle()
        const placed = (side: Side) => side.map('room').objectPlacements?.find(({ id }) => id === 'chest')?.tileX
        expect(everybody(rig).map(placed)).toStrictEqual(always(3, 3))
        await rig.close()
      })
    }

    await it('gives somebody new the layer that comes back with a thing on it', async () => {
      const layer = { id: 'roof', name: 'Roof', visible: true }
      const chest: ObjectPlacement = { id: 'chest', defId: 'sign', layerId: 'roof', tileX: 1, tileY: 1 }
      const rig = await takenBeforeEvaJoins(
        (mia) => mia.engine?.executeCommand(new AddLayerCommand({ layer, index: 0 })),
        (tom) => tom.engine?.executeCommand(new PlaceObjectCommand({ placement: chest })),
      )
      const [tom, eva] = rig.guests
      await eva.openMap('room')
      const layers = (side: Side) => side.map('room').layers.map(({ id }) => id)
      expect(everybody(rig).map(layers)).toStrictEqual(always(['ground'], 3))
      tom.engine?.redo()
      await settle()
      expect(everybody(rig).map(layers)).toStrictEqual(always(['roof', 'ground'], 3))
      const placed = (side: Side) => side.map('room').objectPlacements?.some(({ id }) => id === 'chest')
      expect(everybody(rig).map(placed)).toStrictEqual(always(true, 3))
      await rig.close()
    })

    await it('gives somebody new the layer that comes back with an old stroke', async () => {
      const layer = { id: 'roof', name: 'Roof', visible: true }
      const cells = [{ tileX: 1, tileY: 0, sprites: [{ spriteSetId: 'terrain', spriteId: 2 }], previousSprites: [] }]
      const rig = await takenBeforeEvaJoins(
        (mia) => mia.engine?.executeCommand(new AddLayerCommand({ layer, index: 1 })),
        (tom) => tom.engine?.executeCommand(new PaintCellsCommand({ layerId: 'roof', cells })),
      )
      const [tom, eva] = rig.guests
      await eva.openMap('room')
      tom.engine?.redo()
      await settle()
      const roof = (side: Side) => {
        side.collect()
        return side.map('room').layers.find(({ id }) => id === 'roof')?.sprites
      }
      expect(everybody(rig).map(roof)).toStrictEqual(always([{ x: 1, y: 0, spriteSetId: 'terrain', spriteId: 2 }], 3))
      await rig.close()
    })

    await it('gives somebody new the strokes that lie hidden below new ground', async () => {
      const rig = await twoGames({ friends: 2 })
      const [tom, eva] = rig.guests
      const { host } = rig
      await host.openMap('room')
      await rig.join(tom)
      await tom.openMap('room')
      const { columns, rows } = host.map('room')
      host.engine?.executeCommand(stroke(columns - 1, 3))
      await settle()
      // Cut off, and there again with new ground on it: the stroke is hidden, and Mia can still undo all of it.
      const cut = host.resize('room', { columns: columns - 1, rows })
      await settle()
      if (cut) host.undoResize('room', cut)
      await settle()
      await rig.join(eva)
      const pasts = everybody(rig).map((side) => packHistory(tileHistoryOf(side.map('room'))))
      // The stroke, the new size, and what its undo laid.
      expect(pasts[0]?.open).toBe(3)
      expect(pasts).toStrictEqual(always(pasts[0], 3))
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

    await it('tells the one whose move did not count, whoever moved the thing after them', async () => {
      // Who is first in the host's order, and who comes after it: the host is 0.
      for (const [first, later] of [
        [0, 1],
        [1, 2],
        [2, 1],
      ]) {
        const rig = await atTheTable(2)
        const all = everybody(rig)
        const heard: string[] = []
        for (const { name, session } of all) if (session) session.onMapOverruled = () => heard.push(name)
        const holds = rig.guests.map((guest) => rig.hold('host', guest))
        const move = (who: number, tileX: number) => all[who].change('room', 'counter', (now) => ({ ...now, tileX }))
        move(first, 2)
        await settle()
        move(later, 3)
        await settle()
        for (const release of holds) release()
        await settle()
        expect([first, later, heard]).toStrictEqual([first, later, [all[first].name]])
        const places = all.map((side) => side.map('room').objectPlacements?.find(({ id }) => id === 'counter')?.tileX)
        expect(places).toStrictEqual(always(3, 3))
        await rig.close()
      }
    })

    await it('puts maps made in the same moment beside each other, in one place for everybody', async () => {
      // Who makes one: the host is 0. The other order is the one in which they reach the host.
      for (const makers of [
        [1, 2],
        [2, 1],
        [0, 1],
        [0, 2],
        [0, 1, 2],
      ]) {
        const { rig, stores } = await withStores(2)
        const ids = makers.map((i) => stores[i].createMap('Cave', { columns: 20, rows: 14 }) ?? '')
        await settle()
        const places = stores.map((store) =>
          ids.map((id) => {
            const { atlasX, atlasY } = store.resource?.maps.get(id)?.mapData?.editorData ?? {}
            return `${atlasX}, ${atlasY}`
          }),
        )
        expect(places).toStrictEqual(always(places[0], 3))
        expect(new Set(places[0]).size).toBe(makers.length)
        expect(places[0].some((place) => place.includes('undefined'))).toBe(false)
        await rig.close()
      }
    })
  })
}
