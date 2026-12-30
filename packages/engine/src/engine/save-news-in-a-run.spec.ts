/** The line that says how a save went that a step asked for, in a played project: after the talking, through a door, and only then. */

import { describe, expect, it } from '@gjsify/unit'
import { DialogueStateComponent, HudStateComponent } from '../components/index.ts'
import { MemorySaveStore } from '../services/memory-save-store.ts'
import { type SaveStore, SaveWrite } from '../services/save-store.ts'
import { AUTOSAVE_GAP_MS } from '../systems/moment-save.system.ts'
import { SAVE_NEWS_SLOT } from '../systems/save-news.system.ts'
import type { ActionData } from '../types/data/index.ts'
import { EngineEvent } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { DOM_AVAILABLE, open } from './played-project.ts'
import { settled } from './played-saves.ts'

const LINE_FRAMES = 220
const SAVED = 'Your game is saved'
const TEXT = { type: 'show-text', text: 'The town book' }
const SAVE = { type: 'save-game' }

async function play(options: { store?: boolean; answer?: SaveWrite; guest?: boolean } = {}) {
  const game = await open((maps) => {
    for (const map of Object.values(maps)) map.objectPlacements = []
  })
  game.data.languages = { default: 'en', others: ['de'] }
  const store = new MemorySaveStore('p')
  let writes = 0
  const write = store.write.bind(store)
  store.write = async (...args) => {
    writes++
    return options.answer ?? write(...args)
  }
  if (options.store !== false) game.engine.setSaveStore(() => store as SaveStore)
  if (options.guest) game.engine.setGuest(true)
  await game.engine.loadMap('room')
  game.engine.setRuntimeMode(true)
  game.frame()
  const { events } = game.engine
  const line = () => {
    const value = SessionState.get(game.scene(), HudStateComponent)?.values.get(SAVE_NEWS_SLOT)
    return value && typeof value === 'object' && 'text' in value ? value.text : null
  }
  return {
    ...game,
    events,
    line,
    writes: () => writes,
    /** A thing on the map whose list begins now. */
    start(...actions: Record<string, unknown>[]) {
      const list = actions.map((action, i) => ({ id: `${i}`, ...action })) as ActionData[]
      const inline = { id: 'book', name: 'Book', components: [{ type: 'actions', actions: list }] }
      game.scene().spawnPlacement({ id: 'book', layerId: 'ground', tileX: 5, tileY: 5, inline } as never)
      game.engine.mapEvents?.emit(EngineEvent.TRIGGER_FIRED, {
        entityId: game.entities().at(-1)?.id ?? -1,
        by: 'action-button',
      })
    },
    read() {
      SessionState.unset(game.scene(), DialogueStateComponent)
      game.engine.mapEvents?.emit(EngineEvent.DIALOGUE_CLOSED, {})
    },
    /** Each line there was, one after the other. */
    async lines(frames = LINE_FRAMES, isFirstEnough = false) {
      const seen: string[] = []
      for (let i = 0; i < frames && !(isFirstEnough && seen.length > 0); i++) {
        game.frame()
        await Promise.resolve()
        if (i % 20 === 0) await settled()
        const now = line()
        if (now !== null && now !== seen.at(-1)) seen.push(now)
      }
      return seen
    },
  }
}

export default async () => {
  await describe('the line about a save', async () => {
    if (!DOM_AVAILABLE) return

    await it('comes for a moment when a step saved, and the hero can go on', async () => {
      const game = await play()
      game.start(SAVE)
      expect(await game.lines()).toStrictEqual([SAVED])
      expect(game.line()).toBe(null)
      expect(game.writes()).toBe(1)
      game.start(SAVE)
      expect(await game.lines()).toStrictEqual([SAVED])
    })

    await it('waits for the words of a person to be over, also for those that begin after it', async () => {
      const game = await play()
      game.start(TEXT, SAVE, TEXT)
      expect(await game.lines(60)).toStrictEqual([])
      game.read()
      expect(await game.lines(60)).toStrictEqual([])
      game.read()
      expect(await game.lines(LINE_FRAMES, true)).toStrictEqual([SAVED])
      // Covered before anybody can have read it, so it comes again.
      game.engine.mapEvents?.emit(EngineEvent.SHOW_TEXT_REQUESTED, { text: 'Hello!' } as never)
      expect(await game.lines(60)).toStrictEqual([])
      game.read()
      expect(await game.lines()).toStrictEqual([SAVED])
    })

    await it('says that it did not work, and never that it is saved', async () => {
      const words = async (options: Parameters<typeof play>[0]) => {
        const game = await play(options)
        game.start(SAVE)
        return game.lines()
      }
      const failed = ['It could not be saved']
      for (const answer of [SaveWrite.Failed, SaveWrite.HoldsNewer, SaveWrite.HoldsDamaged])
        expect(await words({ answer })).toStrictEqual(failed)
      expect(await words({ store: false })).toStrictEqual(failed)
      expect(await words({ guest: true })).toStrictEqual(['Only the player who started the game can save'])
    })

    await it('stays away for what the game saves by itself, and for the page of the saves', async () => {
      const game = await play()
      await game.engine.loadMap('cave', { keepRuntimeMode: true })
      expect(await game.lines()).toStrictEqual([])
      expect(game.writes()).toBe(1)
      game.engine.mapEvents?.emit(EngineEvent.ITEM_PICKED_UP, { itemId: 'apple', qty: 1 })
      expect(await game.lines(Math.ceil(AUTOSAVE_GAP_MS / 16) + LINE_FRAMES)).toStrictEqual([])
      expect(game.writes()).toBe(2)
      game.engine.mapEvents?.emit(EngineEvent.SAVE_REQUESTED, { slotId: '1' })
      expect(await game.lines()).toStrictEqual([])
      expect(game.writes()).toBe(3)
    })

    await it('stays away too when one of those fails', async () => {
      const game = await play({ answer: SaveWrite.Failed })
      await game.engine.loadMap('cave', { keepRuntimeMode: true })
      expect(await game.lines()).toStrictEqual([])
      expect(game.writes()).toBe(1)
    })

    await it('goes through a door, whether the save was taken before it or behind it', async () => {
      const behind = await play()
      behind.start(SAVE, { type: 'teleport', targetMapId: 'cave', targetTileX: 1, targetTileY: 4 })
      await behind.engine.loadMap('cave', { keepRuntimeMode: true })
      expect(await behind.lines()).toStrictEqual([SAVED])
      const before = await play()
      before.start(SAVE)
      await settled()
      expect(before.writes()).toBe(1)
      await before.engine.loadMap('cave', { keepRuntimeMode: true })
      expect(await before.lines()).toStrictEqual([SAVED])
    })

    await it('speaks the language of the run', async () => {
      const game = await play()
      game.engine.setPlayLocale('de')
      game.start(SAVE)
      expect(await game.lines()).toStrictEqual(['Dein Spiel ist gespeichert'])
      const broken = await play({ answer: SaveWrite.Failed })
      broken.engine.setPlayLocale('de')
      broken.start(SAVE)
      expect(await broken.lines()).toStrictEqual(['Das Speichern hat nicht geklappt'])
    })

    await it('is gone with the run', async () => {
      const game = await play()
      game.start(SAVE)
      await game.lines(30)
      game.engine.setRuntimeMode(false)
      game.engine.setRuntimeMode(true)
      expect(await game.lines()).toStrictEqual([])
    })
  })
}
