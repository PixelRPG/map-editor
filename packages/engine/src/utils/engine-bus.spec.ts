import { describe, expect, it } from '@gjsify/unit'
import { EngineEvent } from '../types/index.ts'
import { EngineBus, EventWithoutMapError, type MapEvents } from './engine-bus.ts'

const tap = { screenPos: { x: 1, y: 2 } }

/** Two maps of one run, the first on the screen, and what is heard on each and outside. */
function twoMaps(...types: EngineEvent[]) {
  const bus = new EngineBus()
  const [garden, forest] = [bus.forMap(), bus.forMap()]
  garden.show()
  const heard: string[] = []
  for (const type of types) {
    garden.on(type, () => void heard.push(`garden ${type}`))
    bus.on(type, () => void heard.push(`outside ${type}`))
    forest.on(type, () => void heard.push(`forest ${type}`))
  }
  const take = () => heard.splice(0)
  return { bus, garden, forest, take }
}

const holdsOnly = (map: MapEvents, playerId: string) => map.followHeroes((id) => id === playerId)

export default async () => {
  await describe('the event bus of an engine', async () => {
    await it('tells whoever hears all what was said first, also when an answer says something itself', async () => {
      const bus = new EngineBus()
      const map = bus.forMap()
      // An empty text is closed while it is being opened.
      map.on(EngineEvent.SHOW_TEXT_REQUESTED, () => map.emit(EngineEvent.DIALOGUE_CLOSED, {}))
      const later: string[] = []
      map.on(EngineEvent.SHOW_TEXT_REQUESTED, () => void later.push('text'))
      map.on(EngineEvent.DIALOGUE_CLOSED, () => void later.push('closed'))
      const all: string[] = []
      const stop = bus.hearAll((type) => void all.push(type))
      map.emit(EngineEvent.SHOW_TEXT_REQUESTED, { text: '' })
      expect(all).toStrictEqual([EngineEvent.SHOW_TEXT_REQUESTED, EngineEvent.DIALOGUE_CLOSED])
      // What a plain listener gets, and why it is not enough.
      expect(later).toStrictEqual(['closed', 'text'])
      stop()
      map.emit(EngineEvent.DIALOGUE_CLOSED, {})
      expect(all).toHaveLength(2)
    })

    await it('says what happens on a map to that map, and outside only when it is on the screen', async () => {
      const { garden, forest, take } = twoMaps(EngineEvent.SHOW_TEXT_REQUESTED)
      garden.emit(EngineEvent.SHOW_TEXT_REQUESTED, { text: 'Hello' })
      expect(take()).toStrictEqual(['garden show-text-requested', 'outside show-text-requested'])
      forest.emit(EngineEvent.SHOW_TEXT_REQUESTED, { text: 'Hello' })
      expect(take()).toStrictEqual(['forest show-text-requested'])
    })

    await it('says what concerns the run to everybody, in the order they came', async () => {
      const { bus, forest, take } = twoMaps(EngineEvent.SAVE_WRITTEN, EngineEvent.GAME_OVER)
      forest.emit(EngineEvent.GAME_OVER, {})
      expect(take()).toStrictEqual(['garden game-over', 'outside game-over', 'forest game-over'])
      bus.emit(EngineEvent.GAME_OVER, {})
      expect(take()).toHaveLength(3)
    })

    await it('says what a player gets on the map their hero is on, whoever gives it', async () => {
      const { garden, forest, take } = twoMaps(EngineEvent.ITEM_PICKED_UP)
      holdsOnly(garden, 'one')
      holdsOnly(forest, 'two')
      garden.emit(EngineEvent.ITEM_PICKED_UP, { itemId: 'pear', qty: 1, playerId: 'two' })
      expect(take()).toStrictEqual(['forest item-picked-up'])
      garden.emit(EngineEvent.ITEM_PICKED_UP, { itemId: 'pear', qty: 1, playerId: 'one' })
      expect(take()).toStrictEqual(['garden item-picked-up', 'outside item-picked-up'])
      // Nobody has them, or it is not said for whom: it stays where it was said.
      forest.emit(EngineEvent.ITEM_PICKED_UP, { itemId: 'pear', qty: 1, playerId: 'nobody' })
      forest.emit(EngineEvent.ITEM_PICKED_UP, { itemId: 'pear', qty: 1 })
      expect(take()).toStrictEqual(['forest item-picked-up', 'forest item-picked-up'])
    })

    await it('keeps on a map everybody goes from what is still said about a player there', async () => {
      const { garden, forest, take } = twoMaps(EngineEvent.ITEM_PICKED_UP)
      holdsOnly(garden, 'one')
      holdsOnly(forest, 'one')
      garden.leave()
      garden.emit(EngineEvent.ITEM_PICKED_UP, { itemId: 'pear', qty: 1, playerId: 'one' })
      expect(take()).toStrictEqual(['garden item-picked-up', 'outside item-picked-up'])
      // A hero who is about to stand there is not looked for on the map before.
      holdsOnly(forest, 'nobody')
      forest.emit(EngineEvent.ITEM_PICKED_UP, { itemId: 'pear', qty: 1, playerId: 'one' })
      expect(take()).toStrictEqual(['forest item-picked-up'])
    })

    await it('refuses an event of a map that is said without one', async () => {
      const { bus, take } = twoMaps(EngineEvent.POINTER_TAP)
      const say = bus.emit.bind(bus) as (type: string, event: unknown) => void
      let error: unknown
      try {
        say(EngineEvent.POINTER_TAP, tap)
      } catch (thrown) {
        error = thrown
      }
      expect(error instanceof EventWithoutMapError).toBe(true)
      expect(take()).toStrictEqual([])
    })

    await it('lets a map that is over neither say nor hear anything, and one on its way out no more either', async () => {
      const { bus, garden, forest, take } = twoMaps(EngineEvent.SHOW_TEXT_REQUESTED, EngineEvent.GAME_OVER)
      // In the middle of an event, before it has reached the listener of the forest.
      const once = bus.on(EngineEvent.GAME_OVER, () => {
        once.close()
        forest.close()
      })
      forest.on(EngineEvent.GAME_OVER, () => {
        throw new Error('told after it was closed')
      })
      forest.close()
      forest.emit(EngineEvent.SHOW_TEXT_REQUESTED, { text: 'Hello' })
      forest.emit(EngineEvent.GAME_OVER, {})
      expect(take()).toStrictEqual([])
      forest.on(EngineEvent.GAME_OVER, () => {
        throw new Error('put on after it was closed')
      })
      bus.emit(EngineEvent.GAME_OVER, {})
      expect(take()).toStrictEqual(['garden game-over', 'outside game-over'])
      garden.close()
    })

    await it('says to whoever hears all which map it was', async () => {
      const { bus, garden, forest } = twoMaps()
      const from: (MapEvents | null)[] = []
      bus.hearAll((_type, _event, map) => void from.push(map))
      garden.emit(EngineEvent.SKIP_REQUESTED, {})
      forest.emit(EngineEvent.SKIP_REQUESTED, {})
      forest.emit(EngineEvent.GAME_OVER, {})
      expect(from[0] === garden && from[1] === forest && from[2] === null).toBe(true)
    })

    await it('hears once what is meant for the listener, and forgets by name', async () => {
      const { bus, garden, forest, take } = twoMaps()
      const heard: string[] = []
      bus.once(EngineEvent.SKIP_REQUESTED, () => void heard.push('outside'))
      forest.emit(EngineEvent.SKIP_REQUESTED, {})
      expect(heard).toHaveLength(0)
      garden.emit(EngineEvent.SKIP_REQUESTED, {})
      garden.emit(EngineEvent.SKIP_REQUESTED, {})
      expect(heard).toStrictEqual(['outside'])
      const hear = () => void heard.push('garden')
      garden.on(EngineEvent.SKIP_REQUESTED, hear)
      forest.on(EngineEvent.SKIP_REQUESTED, hear)
      garden.off(EngineEvent.SKIP_REQUESTED, hear)
      garden.emit(EngineEvent.SKIP_REQUESTED, {})
      expect(heard).toHaveLength(1)
      forest.emit(EngineEvent.SKIP_REQUESTED, {})
      expect(heard).toHaveLength(2)
      expect(take()).toHaveLength(0)
    })
  })
}
