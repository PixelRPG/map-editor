/** The device of whoever leads went out in the middle, and its last save goes on in another engine. */

import { expect } from '@gjsify/unit'
import type { SaveFile } from '../format/save-file.ts'
import { memorySaves } from '../services/memory-save-store.ts'
import { parseSlot } from '../services/save-store.ts'
import type { DeviceLine } from '../sync/device-line.ts'
import { GuestSeats } from '../sync/guest-seats.ts'
import { atADoor } from './door-rig.ts'
import { GUEST, playTwo, type TwoDevices } from './two-devices-rig.ts'
import { ME } from './two-heroes-rig.ts'

/** Where the editor looks when the save is loaded. */
export const EDITOR_LOOKS = { x: 41, y: 23, zoom: 1.5 }

/** Fox played and had two apples when it happened. `begin` with another engine at the leader, where the save is loaded already. */
export async function afterACrash(
  ground: TwoDevices = {},
  next: TwoDevices = ground,
  {
    change,
    before,
  }: { change?(file: SaveFile): void; before?(rig: Awaited<ReturnType<typeof playTwo>>): Promise<unknown> } = {},
) {
  const texts: string[] = []
  const rig = await playTwo(ground)
  const first = rig.leader.game.engine
  first.setSaveStore(memorySaves((text) => texts.push(text)))
  const { door, fox } = await atADoor(rig)
  first.setBagItem(GUEST, 'apple', 2)
  await before?.(rig)
  first.wishSave()
  await rig.pass(6000)
  const kept = door.tickets
  const parsed = parseSlot(texts.at(-1) ?? null, first.gameProjectResource?.data.id ?? '')
  if (!parsed || !('file' in parsed)) throw new Error('there is no save')
  change?.(parsed.file as SaveFile)
  fox.line.hangUp()

  const second = await playTwo(next)
  second.leave()
  const { game } = second.leader
  Object.assign(rig.leader, { game })
  const { engine } = game
  engine.setRuntimeMode(false)
  engine.setSaveStore(memorySaves())
  Object.assign(engine.excalibur.currentScene.camera, EDITOR_LOOKS)
  expect(await engine.loadSave(parsed.file as SaveFile, 'auto')).toBe(null)
  game.frame(2)
  const again = new GuestSeats(3, 600_000, (list) => engine.together.doorKeeps(list), kept)
  return {
    ...rig,
    engine,
    door: again,
    fox,
    expects: (playerId = GUEST) =>
      engine.together.waitFor({ place: fox.seat, playerId, name: 'Fox', silentMs: 20_000 }),
    comes: async (ticket?: string) => {
      const line = rig.newLine()
      const answer = again.admit({ events: line.host.events, replace: line.hangUp } as unknown as DeviceLine, ticket)
      if (!('ticket' in answer)) throw new Error(answer.refused)
      engine.together.lead(line.host, { name: 'Fox', place: answer.seat, isBack: answer.isBack })
      const along = rig.guest.game.engine.together.playAlong(line.guest)
      await rig.pass(800)
      return { ...answer, plays: along.plays }
    },
    bags: () => [ME, GUEST].map((playerId) => engine.getRuntimeSnapshot()?.players[playerId]?.bag),
  }
}
