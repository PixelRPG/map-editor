/** Somebody goes away for good, and somebody is only there when something has happened, in a played project. */

import { describe, expect, it } from '@gjsify/unit'
import { TriggerComponent } from '../components/index.ts'
import type { ObjectPlacement } from '../types/data/index.ts'
import { EngineEvent } from '../types/index.ts'
import { ANN, asks, at, JOIN, play, say, together } from './friend-rig.ts'
import { DOM_AVAILABLE } from './played-project.ts'

const AWAY = { id: 'away', type: 'go-away', target: 'this' }
const met = (value = true) => ({ id: `met-${value}`, type: 'set-flag', flag: 'met', value })
const when = (equals = true) => ({ type: 'presence', when: { type: 'flag-is', flag: 'met', equals } })
const awayThing = (targetPlacementId: string) => ({ ...AWAY, target: 'placement', targetPlacementId })

type Rig = Awaited<ReturnType<typeof play>>

/** Say that the hero has met somebody, or has not, the way a list does. */
function set({ engine, frame }: Rig, value = true) {
  engine.events.emit(EngineEvent.FLAG_SET, { flag: 'met', value })
  frame(2)
}

/** A room where `thing` stands at (3, 1), two tiles right of the hero. */
async function room(components: unknown[], actions?: unknown[], own?: Partial<ObjectPlacement>) {
  const game = await play({ actions })
  game.define('thing', components)
  game.maps.room.objectPlacements?.push({ ...at('p-thing', 3, 1, 'thing'), ...own } as ObjectPlacement)
  game.engine.projectChanged()
  await game.engine.loadMap('room')
  game.start()
  return game
}

export default async () => {
  if (!DOM_AVAILABLE) return

  await describe('somebody goes away', async () => {
    await it('at once, and their list is told to its end', async () => {
      const game = await play({ actions: [say('Bye'), AWAY, say('Gone'), met()] })
      game.start()
      game.talk()
      expect(game.where('p-ann')).toStrictEqual([[2, 1]])
      game.read()
      expect(game.where('p-ann')).toStrictEqual([])
      expect(game.said).toStrictEqual(['Bye', 'Gone'])
      game.read()
      expect(game.engine.getRuntimeSnapshot()?.flags.met).toBe(true)
      // Nobody is left who holds the hero up, and nothing of the list.
      game.steer('right', 2)
      expect(game.heroAt()).toStrictEqual([3, 1])
      expect(game.entities().some((entity) => entity.name === 'list-without-body')).toBe(false)
    })

    await it('and has been talked to all the same', async () => {
      const game = await play({ actions: [say('Bye'), AWAY] })
      game.start()
      game.talk()
      game.read()
      expect(game.engine.getRuntimeSnapshot()?.players.local?.talkedTo).toStrictEqual(['ann'])
    })

    await it('for this playthrough: through a door, a save and a load, and is back with a new one', async () => {
      const game = await play({ actions: [AWAY] })
      game.start()
      game.talk()
      await game.go('cave')
      await game.go('room')
      expect(game.where('p-ann')).toStrictEqual([])
      const file = await game.save()
      expect(file.record.world.removedThings).toStrictEqual(['p-ann'])
      game.engine.setRuntimeMode(false)
      expect(game.where('p-ann')).toStrictEqual([[2, 1]])
      await game.engine.newGame()
      game.frame(3)
      expect(game.where('p-ann')).toStrictEqual([[2, 1]])
      await game.load(file)
      expect(game.where('p-ann')).toStrictEqual([])
    })

    await it('when somebody else says so, a thing like a person', async () => {
      const game = await room([{ type: 'collision' }], [awayThing('p-thing'), awayThing(''), awayThing('nobody')])
      expect(game.where('p-thing')).toStrictEqual([[3, 1]])
      game.talk()
      expect(game.where('p-thing')).toStrictEqual([])
      expect(game.where('p-ann')).toStrictEqual([[2, 1]])
      expect(game.engine.getRuntimeSnapshot()?.removedThings).toStrictEqual(['p-thing'])
    })

    await it('and comes along with nobody any more', async () => {
      const game = await together({ actions: [asks({ type: 'comes-along', entityId: 'ann' }, [AWAY], [JOIN])] })
      expect(game.friend()).toStrictEqual(ANN)
      await game.go('cave')
      game.talk()
      expect(game.follows()).toStrictEqual([])
      expect(game.friend()).toBe(null)
      await game.go('room')
      expect(game.where('p-ann')).toStrictEqual([])
    })
  })

  await describe('somebody is only there when something has happened', async () => {
    await it('then comes, takes room, and leaves it when it is no longer so', async () => {
      const game = await room([{ type: 'collision' }, when()], [awayThing('p-ann')])
      expect(game.where('p-thing')).toStrictEqual([])
      game.talk()
      set(game)
      expect(game.where('p-thing')).toStrictEqual([[3, 1]])
      game.steer('right', 2)
      expect(game.heroAt()).toStrictEqual([2, 1])
      set(game, false)
      game.steer('right', 1)
      expect(game.heroAt()).toStrictEqual([3, 1])
    })

    await it('and not where the hero stands, before they have left', async () => {
      const game = await room([{ type: 'collision' }, when()], [awayThing('p-ann')])
      game.talk()
      game.steer('right', 2)
      set(game)
      game.rest()
      expect(game.where('p-thing')).toStrictEqual([])
      game.steer('right', 1)
      expect(game.where('p-thing')).toStrictEqual([[3, 1]])
    })

    await it('at once beside a hero who touches its tile, so nobody walks through a lamp that is lit', async () => {
      const game = await room([{ type: 'collision' }, when(false)], [awayThing('p-ann')])
      game.define('lit', [{ type: 'collision' }, when()])
      game.maps.room.objectPlacements?.push(at('p-lit', 3, 1, 'lit') as ObjectPlacement)
      game.engine.projectChanged()
      await game.engine.loadMap('room')
      game.start()
      game.talk()
      game.steer('right', 2)
      expect(game.heroAt()).toStrictEqual([2, 1])
      set(game)
      expect([game.where('p-thing'), game.where('p-lit')]).toStrictEqual([[], [[3, 1]]])
      game.steer('right', 2)
      expect(game.heroAt()).toStrictEqual([2, 1])
    })

    await it('but at once under their feet when it takes no room', async () => {
      const game = await room([when()], [awayThing('p-ann')])
      game.talk()
      game.steer('right', 2)
      set(game)
      expect(game.where('p-thing')).toStrictEqual([[3, 1]])
    })

    await it('from the start of the map on, also after a door', async () => {
      const game = await room([{ type: 'trigger', on: 'auto' }, { type: 'actions', actions: [say('Here')] }, when()])
      set(game)
      // What begins on entering the map has to wait for that.
      expect(game.said).toStrictEqual([])
      await game.go('cave')
      await game.go('room')
      game.rest()
      expect(game.said).toStrictEqual(['Here'])
    })

    await it('and in the middle of a talk only goes when that is over', async () => {
      const game = await play({ actions: [met(), say('Bye'), say('Really')], components: [when(false)] })
      game.start()
      game.talk()
      expect(game.where('p-ann')).toStrictEqual([[2, 1]])
      game.read()
      expect(game.where('p-ann')).toStrictEqual([[2, 1]])
      game.read()
      expect(game.said).toStrictEqual(['Bye', 'Really'])
      expect(game.where('p-ann')).toStrictEqual([])
    })

    await it('does not go off again in the same visit', async () => {
      const once = { type: 'trigger', on: 'action-button', once: true }
      const game = await room([once, { type: 'actions', actions: [say('Boo')] }, when(false)])
      game.talk('p-thing')
      game.read()
      set(game)
      expect(game.where('p-thing')).toStrictEqual([])
      set(game, false)
      expect(game.thing('p-thing')[0]?.get(TriggerComponent)?.once).toBe(true)
      game.talk('p-thing')
      expect(game.said).toStrictEqual(['Boo'])
    })

    await it('stays gone once sent away, whatever happens then', async () => {
      const game = await room([when(false)], [awayThing('p-thing')])
      set(game)
      game.talk()
      set(game, false)
      expect(game.where('p-thing')).toStrictEqual([])
    })

    await it('a friend stays with the hero until they say goodbye', async () => {
      const game = await together({ components: [when(false)] })
      set(game)
      game.steer('down', 2)
      expect(game.follows()).toStrictEqual(['p-ann'])
      expect(game.where('p-ann').length).toBe(1)
    })

    await it('and is not at home as well when the map of their home is entered or loaded', async () => {
      const game = await together({ components: [when(false)] })
      await game.go('cave')
      await game.go('room')
      game.rest()
      expect([game.follows(), game.where('p-ann').length]).toStrictEqual([['p-ann'], 1])
      await game.load(await game.save())
      game.rest()
      expect([game.follows(), game.where('p-ann').length]).toStrictEqual([['p-ann'], 1])
    })

    await it('while the condition is not finished, always; and a place can say so too', async () => {
      const draft = { type: 'presence', when: { type: 'flag-is', flag: '' } }
      expect((await room([draft])).where('p-thing').length).toBe(1)
      const always = { overrides: { components: [{ type: 'presence' }] } }
      expect((await room([when()], undefined, always)).where('p-thing').length).toBe(1)
      const own = { overrides: { components: [when()] } }
      expect((await room([], undefined, own)).where('p-thing').length).toBe(0)
    })

    await it('but in the editor it is always on the map', async () => {
      const game = await room([])
      game.define('thing', [when()])
      game.engine.setRuntimeMode(false)
      game.engine.projectChanged()
      expect(game.where('p-thing')).toStrictEqual([[3, 1]])
      await game.engine.newGame()
      game.frame(3)
      expect(game.where('p-thing')).toStrictEqual([])
    })
  })
}
