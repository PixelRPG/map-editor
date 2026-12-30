/**
 * The save pages of a run that is really paused: what reaches the store, and
 * what the cards say when its answers come late, badly or not at all. The
 * store is a double whose answers the spec gives when it likes.
 */
import { describe, expect, it } from '@gjsify/unit'
import { Entity, Keys } from 'excalibur'
import {
  ActionRunComponent,
  GameSaveStateComponent,
  MenuStateComponent,
  SaveCardsComponent,
} from '../components/index.ts'
import { DOM_AVAILABLE, open } from '../engine/played-project.ts'
import type { SaveFile } from '../format/save-file.ts'
import { SaveDamage } from '../format/save-file.ts'
import { emptyPlayerRecord, emptySaveRecord } from '../format/save-record.ts'
import { setCanQuit } from '../services/host-quit.ts'
import { MENU_WORDS, SAVE_FAILED_WORDS, savedTime } from '../services/menu-words.ts'
import { SaveRefusal } from '../services/save-refusal.ts'
import { popMenuPage, topMenuPage } from '../services/menu-state.ts'
import { memorySaves } from '../services/memory-save-store.ts'
import { playerOptions } from '../services/player-options.ts'
import type { SaveCardFailure } from '../services/save-menu.ts'
import {
  type SaveHeader,
  type SaveReplace,
  type SaveSlotId,
  type SaveSlotInfo,
  type SaveStore,
  SaveWrite,
} from '../services/save-store.ts'
import { type LocalizedText, resolveText } from '../types/data/LocalizedText.ts'
import type { MenuRow } from '../types/MenuPage.ts'
import { EngineEvent } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'

/** Everything that was answered has reached the page. */
const settled = () => new Promise<void>((resolve) => setTimeout(resolve, 0))

const inTimeOf = (locale: string) => resolveText(savedTime(OLD.savedAt, locale) ?? '', locale, 'en')
const headerOf = ({ record: _, ...header }: SaveFile): SaveHeader => ({ ...header, newer: false })
const OLD: SaveHeader = {
  projectId: 'p',
  projectName: 'P',
  savedAt: '2026-01-02T10:00:00.000Z',
  mapName: 'Mill',
  playTimeMs: 0,
  playerId: 'local',
  newer: false,
}

/** Keeps headers. With `hold` an answer waits for `release`. */
class StoreDouble {
  public slots: SaveSlotInfo[] = [
    { slotId: '1', kind: 'empty' },
    { slotId: '2', kind: 'ok', header: OLD },
    { slotId: '3', kind: 'damaged', damage: SaveDamage.Unreadable, older: OLD },
    { slotId: 'auto', kind: 'ok', header: OLD },
  ]
  public readonly calls: string[] = []
  public hold = false
  public fail: SaveWrite | null = null
  public restores: boolean | 'throws' = true
  public unreadable = false
  private readonly held: (() => void)[] = []

  async list(): Promise<SaveSlotInfo[]> {
    this.calls.push('list')
    const { unreadable } = this
    const slots = structuredClone(this.slots)
    await this.turn()
    if (unreadable) throw new Error('a store must not do this')
    return slots
  }

  async write(slotId: SaveSlotId, file: SaveFile, replace?: SaveReplace): Promise<SaveWrite> {
    this.calls.push(['write', slotId, replace].filter(Boolean).join(' '))
    const header = headerOf(file)
    await this.turn()
    if (this.fail) return this.fail
    this.put({ slotId, kind: 'ok', header })
    return SaveWrite.Written
  }

  async restoreOlder(slotId: SaveSlotId): Promise<boolean> {
    this.calls.push(`restore ${slotId}`)
    await this.turn()
    if (this.restores === 'throws') throw new Error('a store must not do this')
    if (this.restores) this.put({ slotId, kind: 'ok', header: OLD })
    return this.restores
  }

  /** Give the answer that waits at `index`. */
  async release(index = 0): Promise<void> {
    this.held.splice(index, 1)[0]?.()
    await settled()
  }

  private put(info: SaveSlotInfo): void {
    this.slots = this.slots.map((slot) => (slot.slotId === info.slotId ? info : slot))
  }

  private turn(): Promise<void> {
    return this.hold ? new Promise((resolve) => this.held.push(resolve)) : Promise.resolve()
  }
}

async function paused(options: { store?: StoreDouble | null; guest?: boolean } = {}) {
  const game = await open()
  setCanQuit(game.engine.excalibur, true)
  for (const map of Object.values(game.maps)) map.objectPlacements = []
  await game.engine.loadMap('room')
  const store = options.store === undefined ? new StoreDouble() : options.store
  if (store) game.engine.setSaveStore(() => store as unknown as SaveStore)
  if (options.guest) game.engine.setGuest(true)
  game.engine.setRuntimeMode(true)
  game.tick()
  // The reading of the beginning is not what most of these look at.
  store?.calls.splice(0)
  game.engine.pauseRun()
  await (store?.hold ? store.release() : settled())

  const menu = () => SessionState.get(game.scene(), MenuStateComponent)
  const page = () => topMenuPage(menu() as MenuStateComponent)
  const saveCards = () => menu()?.stack.find(({ id }) => id === 'save')
  return {
    ...game,
    menu,
    page,
    store: store ?? new StoreDouble(),
    /** Pick a row the way `MenuSystem` tells of it. */
    async pick(row: string) {
      expect(page().rows.map(({ id }) => id)).toContain(row)
      page().cursor = page().rows.findIndex(({ id }) => id === row)
      game.engine.mapEvents?.emit(EngineEvent.MENU_ROW_PICKED, { page: page().id, row })
      await settled()
    },
    /** What the card of a slot says. */
    card(slotId: string) {
      const row = saveCards()?.rows.find(({ id }) => id === slotId)
      return (row?.details ?? []).map(({ text }) => resolveText(text, 'en', 'en'))
    },
    writes: () => (store?.calls ?? []).filter((call) => call !== 'list'),
    cursorRow: () => page().rows[page().cursor].id,
  }
}

type Paused = Awaited<ReturnType<typeof paused>>

/** From the pause to the question before quitting, by the keys: `MenuSystem` asks it. */
function askToQuit(g: Paused): void {
  const keys = new Set<Keys>()
  const input = g.scene().engine.input as unknown as { keyboard: unknown }
  input.keyboard = { isHeld: (key: Keys) => keys.has(key), wasPressed: () => false }
  g.frame(2)
  // It is the last row: one press up from the first, so it is on screen as well.
  g.page().cursor = 0
  keys.add(Keys.Up)
  g.frame(2)
  keys.clear()
  g.frame(2)
  expect(g.cursorRow()).toBe('quit')
  keys.add(Keys.Enter)
  g.frame(2)
  keys.clear()
  g.frame(2)
  expect(g.page().id).toBe('quit')
}

const said = (text: LocalizedText) => resolveText(text, 'en', 'en')
const failed = (reason: SaveCardFailure) => resolveText(SAVE_FAILED_WORDS[reason], 'en', 'en')

export default async () => {
  if (!DOM_AVAILABLE) return

  await describe('the row "Save" of a pause', async () => {
    const row = (g: Awaited<ReturnType<typeof paused>>) => g.page().rows.find(({ id }) => id === 'save')

    await it('is there with a store and not without one', async () => {
      expect(row(await paused())).toStrictEqual({ id: 'save', label: MENU_WORDS.save })
      expect(row(await paused({ store: null }))).toBeUndefined()
    })

    await it('tells a guest why not, and asks no store', async () => {
      const g = await paused({ guest: true })
      expect(row(g)?.disabled).toStrictEqual(SAVE_FAILED_WORDS.guest)
      expect(g.store.calls).toStrictEqual([])
    })
  })

  await describe('the save page', async () => {
    await it('reads the slots once as the menu opens, and never per frame', async () => {
      const g = await paused()
      await g.pick('save')
      g.frame(20)
      await g.pick('back')
      await g.pick('save')
      expect(g.store.calls).toStrictEqual(['list'])
      expect(g.page().id).toBe('save')
      await g.pick('back')
      expect(g.page().id).toBe('pause')
    })

    await it('says that the saves of a test run go with it, and nothing in the finished game', async () => {
      const isSaid = async (store: StoreDouble) => {
        const g = await paused({ store })
        await g.pick('save')
        return g.page().rows.some(({ id }) => id === 'test-run')
      }
      expect(await isSaid(new StoreDouble())).toBe(false)
      expect(await isSaid(Object.assign(new StoreDouble(), { isForTestRun: true }))).toBe(true)
    })

    await it('writes an empty slot at once, and the card with its new time is the answer', async () => {
      const g = await paused()
      await g.pick('save')
      await g.pick('1')
      expect(g.store.calls).toStrictEqual(['list', 'write 1', 'list'])
      expect(g.card('1').slice(0, 2)).toStrictEqual(['Room', 'Less than a minute'])
      expect(g.card('1')).toHaveLength(3)
      expect([g.page().id, g.cursorRow()]).toStrictEqual(['save', '1'])
    })

    await it('asks once before a filled slot is written over', async () => {
      const g = await paused()
      await g.pick('save')
      await g.pick('2')
      expect([g.page().id, g.cursorRow(), g.writes().length]).toStrictEqual(['save-over', 'back', 0])
      await g.pick('back')
      expect([g.page().id, g.cursorRow(), g.writes().length]).toStrictEqual(['save', '2', 0])
      await g.pick('2')
      await g.pick('write-2')
      expect([g.page().id, g.cursorRow(), g.writes().join()]).toStrictEqual(['save', '2', 'write 2'])
      expect(g.card('2')[0]).toBe('Room')
    })

    await it('never writes the autosave', async () => {
      const g = await paused()
      await g.pick('save')
      expect(g.page().rows.at(-1)).toMatchObject({ id: 'auto', kind: 'text' })
    })

    await it('writes over a newer save only with the answer to that question', async () => {
      const store = new StoreDouble()
      store.slots[1] = { slotId: '2', kind: 'ok', header: { ...OLD, newer: true } }
      const g = await paused({ store })
      await g.pick('save')
      await g.pick('2')
      expect(g.writes()).toStrictEqual([])
      await g.pick('write-newer-2')
      expect(g.writes()).toStrictEqual(['write 2 holds-newer'])
    })
  })

  await describe('the row "Load" of a pause', async () => {
    const testRun = () => Object.assign(new StoreDouble(), { isForTestRun: true, read: async () => null })
    const has = async (options: Parameters<typeof paused>[0]) =>
      (await paused(options)).page().rows.some(({ id }) => id === 'load')

    await it('is there where the game can be saved, and for no guest', async () => {
      expect([
        await has({ store: testRun() }),
        await has({}),
        await has({ store: null }),
        await has({ store: testRun(), guest: true }),
      ]).toStrictEqual([true, true, false, false])
    })

    await it('goes on from a save that loads, the autosave too, and shows the others', async () => {
      const g = await paused({ store: testRun() })
      const asked: string[] = []
      g.engine.events.on(EngineEvent.LOAD_REQUESTED, ({ slotId }) => asked.push(slotId))
      await g.pick('load')
      expect(g.page().rows.map(({ id, kind }) => [id, kind])).toStrictEqual([
        ['back', undefined],
        ['1', 'text'],
        ['2', undefined],
        ['3', 'text'],
        ['auto', undefined],
      ])
      await g.pick('1')
      await g.pick('back')
      expect([g.page().id, asked.length]).toStrictEqual(['pause', 0])
      await g.pick('load')
      await g.pick('auto')
      expect([asked, g.menu() ?? null]).toStrictEqual([['auto'], null])
    })

    await it('asks outside a test run, because what came after the last save is lost', async () => {
      const g = await paused({})
      const asked: string[] = []
      g.engine.events.on(EngineEvent.LOAD_REQUESTED, ({ slotId }) => asked.push(slotId))
      await g.pick('load')
      await g.pick('auto')
      const { id, rows, cursor } = g.page()
      expect([id, rows[cursor].id, asked.length]).toStrictEqual(['load-over', 'back', 0])
      await g.pick('back')
      expect(g.page().id).toBe('load')
      await g.pick('auto')
      await g.pick('load-auto')
      expect([asked, g.menu() ?? null]).toStrictEqual([['auto'], null])
    })

    await it('brings back a run that was saved a moment ago', async () => {
      const g = await paused({ store: null })
      g.engine.setSaveStore(memorySaves())
      const heard = (event: EngineEvent) =>
        new Promise<void>((resolve) => g.engine.events.once(event as never, () => resolve()))
      const flags = () => SessionState.get(g.scene(), GameSaveStateComponent)?.record.world.flags ?? {}
      flags().saved = 1
      const written = heard(EngineEvent.SAVE_WRITTEN)
      g.engine.mapEvents?.emit(EngineEvent.SAVE_REQUESTED, { slotId: '1' })
      await written
      await settled()
      flags().saved = 2
      const loaded = heard(EngineEvent.SAVE_LOADED)
      g.engine.events.emit(EngineEvent.LOAD_REQUESTED, { slotId: '1' })
      await loaded
      expect(flags().saved).toBe(1)
    })
  })

  await describe('the question before quitting', async () => {
    const asked = async (options?: Parameters<typeof paused>[0]) => {
      const g = await paused(options)
      askToQuit(g)
      return { ...g, rows: () => g.page().rows.map(({ id }) => id), told: () => said(g.page().rows[0].label) }
    }

    await it('offers to save first and says when that was last done', async () => {
      const g = await asked()
      expect([g.rows(), g.cursorRow()]).toStrictEqual([
        ['saving', 'quit', 'save-first', 'keep-playing'],
        'keep-playing',
      ])
      expect(g.told()).toBe('Not saved yet')
    })

    await it('is the way back from the save page, with the new time and the cursor on the harmless answer', async () => {
      const g = await asked()
      await g.pick('save-first')
      expect(g.page().id).toBe('save')
      await g.pick('1')
      expect([g.writes(), g.page().id]).toStrictEqual([['write 1'], 'save'])
      await g.pick('back')
      expect([g.page().id, g.told(), g.cursorRow()]).toStrictEqual(['quit', 'Saved just now', 'keep-playing'])
      await g.pick('save-first')
      await g.pick('back')
      expect(g.cursorRow()).toBe('keep-playing')
    })

    await it('says nothing new after a save that failed', async () => {
      const g = await asked()
      g.store.fail = SaveWrite.Failed
      await g.pick('save-first')
      await g.pick('1')
      await g.pick('back')
      expect(g.told()).toBe('Not saved yet')
    })

    await it('asks as before without a store and in the game of somebody else', async () => {
      for (const options of [{ store: null }, { guest: true }]) {
        expect((await asked(options)).rows()).toStrictEqual(['quit', 'keep-playing'])
      }
    })

    await it('counts a save the game took by itself, also before a door, and not the ones of another run', async () => {
      const g = await paused()
      g.engine.resumeRun()
      await g.engine.loadMap('cave', { keepRuntimeMode: true, spawnOverride: { tileX: 1, tileY: 1 } })
      await settled()
      await g.engine.loadMap('cave', { keepRuntimeMode: true, spawnOverride: { tileX: 2, tileY: 1 } })
      g.engine.pauseRun()
      askToQuit(g)
      expect(said(g.page().rows[0].label)).toBe('Saved just now')
      g.engine.setRuntimeMode(false)
      g.engine.setRuntimeMode(true)
      g.engine.pauseRun()
      askToQuit(g)
      expect(said(g.page().rows[0].label)).toBe('Not saved yet')
    })
  })

  await describe('the question in a run that goes on from a save', async () => {
    const DAY_MS = 24 * 60 * 60_000
    const goOn = async (savedAt: string | null) => {
      const g = await paused()
      const { newer: _, ...header } = OLD
      const record = emptySaveRecord()
      record.players.local = { ...emptyPlayerRecord(), mapId: 'room', tileX: 1, tileY: 1 }
      expect(await g.engine.loadSave({ ...header, mapName: 'Mill', savedAt, record }, '2')).toBe(null)
      await settled()
      const ask = () => {
        g.engine.pauseRun()
        askToQuit(g)
        return said(g.page().rows[0].label)
      }
      return { ...g, ask }
    }

    await it('begins with the time of that save, and an automatic one is newer', async () => {
      const g = await goOn(new Date(Date.now() - 3 * DAY_MS - 1000).toISOString())
      expect(g.ask()).toBe('Saved 3 days ago')
      g.engine.resumeRun()
      await g.engine.loadMap('cave', { keepRuntimeMode: true, spawnOverride: { tileX: 1, tileY: 1 } })
      g.frame(2)
      await settled()
      expect(g.writes()).toStrictEqual(['write auto'])
      expect(g.ask()).toBe('Saved just now')
    })

    await it('says "not yet" where the save does not tell its time', async () => {
      expect((await goOn(null)).ask()).toBe('Not saved yet')
    })
  })

  await describe('what a host is told of the slots', async () => {
    const saves = (g: Paused) => g.engine.getRuntimeSnapshot()?.saves
    const kinds = (g: Paused) => saves(g)?.slots.map(({ kind }) => kind)

    await it('is there as the run begins, new after each save, and gone with the run', async () => {
      const g = await paused()
      let told = 0
      g.engine.events.on(EngineEvent.SAVE_SLOTS_READ, () => void told++)
      g.engine.resumeRun()
      expect(kinds(g)).toStrictEqual(['empty', 'ok', 'damaged', 'ok'])
      g.engine.mapEvents?.emit(EngineEvent.SAVE_REQUESTED, { slotId: '1' })
      await settled()
      expect([told, kinds(g)?.[0]]).toStrictEqual([1, 'ok'])
      g.frame(10)
      expect([told, g.store.calls.filter((call) => call === 'list').length]).toStrictEqual([1, 2])
      g.engine.setRuntimeMode(false)
      expect(saves(g)).toBe(null)
    })

    await it('says what went wrong with a slot, and forgets it when it works', async () => {
      const g = await paused()
      g.engine.resumeRun()
      g.store.fail = SaveWrite.Failed
      g.engine.mapEvents?.emit(EngineEvent.SAVE_REQUESTED, { slotId: '2' })
      await settled()
      expect(saves(g)?.failed).toStrictEqual({ '2': SaveWrite.Failed })
      g.store.fail = null
      g.engine.mapEvents?.emit(EngineEvent.SAVE_REQUESTED, { slotId: '2' })
      await settled()
      expect(saves(g)?.failed).toStrictEqual({})
    })

    await it('forgets a refusal as soon as its reason is over, and says so once', async () => {
      const g = await paused()
      g.engine.resumeRun()
      const scene = g.scene()
      const wait = { actions: [{ id: 'w', type: 'wait' as const, ms: 60_000 }], cursor: 0 }
      const list = new Entity([new ActionRunComponent([wait], true, 'auto', 'local')])
      scene.add(list)
      g.engine.mapEvents?.emit(EngineEvent.SAVE_REQUESTED, { slotId: '1' })
      await settled()
      let told = 0
      g.engine.events.on(EngineEvent.SAVE_SLOTS_READ, () => void told++)
      g.frame(3)
      expect([told, saves(g)?.failed]).toStrictEqual([0, { '1': SaveRefusal.Busy }])
      scene.remove(list)
      g.frame(3)
      expect([told, saves(g)?.failed]).toStrictEqual([1, {}])
    })

    await it('keeps a failure of the store, which no passing of time puts right', async () => {
      const g = await paused()
      g.engine.resumeRun()
      g.store.fail = SaveWrite.Failed
      g.engine.mapEvents?.emit(EngineEvent.SAVE_REQUESTED, { slotId: '2' })
      await settled()
      g.frame(5)
      expect(saves(g)?.failed).toStrictEqual({ '2': SaveWrite.Failed })
    })

    await it('is nothing for a guest', async () => {
      expect(saves(await paused({ guest: true }))).toBe(null)
    })
  })

  await describe('a damaged save', async () => {
    await it('goes back to its older copy', async () => {
      const g = await paused()
      await g.pick('save')
      await g.pick('3')
      expect([g.page().id, g.cursorRow()]).toStrictEqual(['save-damaged', 'back'])
      await g.pick('older-3')
      expect(g.store.calls).toStrictEqual(['list', 'restore 3', 'list'])
      expect([g.page().id, g.card('3')[0]]).toStrictEqual(['save', 'Mill'])
    })

    await it('says when the older copy could not be put back', async () => {
      for (const restores of [false, 'throws'] as const) {
        const g = await paused()
        g.store.restores = restores
        await g.pick('save')
        await g.pick('3')
        await g.pick('older-3')
        expect(g.card('3')).toStrictEqual([failed('older'), MENU_WORDS.saveDamaged.en])
      }
    })

    await it('is written over by "Start again here" alone', async () => {
      const g = await paused()
      await g.pick('save')
      await g.pick('3')
      await g.pick('write-damaged-3')
      expect(g.writes()).toStrictEqual(['write 3 holds-damaged'])
      expect(g.card('3')[0]).toBe('Room')
    })
  })

  await describe('a save that fails', async () => {
    await it('says so on its card, keeps what was there, and forgets it when the next one works', async () => {
      const g = await paused()
      await g.pick('save')
      const before = g.card('2')
      g.store.fail = SaveWrite.Failed
      await g.pick('2')
      await g.pick('write-2')
      expect(g.card('2')).toStrictEqual([failed(SaveWrite.Failed), ...before])
      expect(g.card('1')).toStrictEqual([MENU_WORDS.saveEmpty.en])
      expect(g.cursorRow()).toBe('2')
      g.store.fail = null
      await g.pick('2')
      await g.pick('write-2')
      expect(g.card('2')[0]).toBe('Room')
    })

    await it('says so where the slot turned out to hold something else', async () => {
      const g = await paused()
      await g.pick('save')
      g.store.fail = SaveWrite.HoldsNewer
      await g.pick('1')
      expect(g.card('1')[0]).toBe(failed(SaveWrite.HoldsNewer))
    })

    await it('says so to somebody who became a guest meanwhile', async () => {
      const g = await paused()
      await g.pick('save')
      g.engine.setGuest(true)
      await g.pick('1')
      expect(g.writes()).toStrictEqual([])
      expect(g.card('1')).toStrictEqual([failed('guest' as SaveCardFailure), MENU_WORDS.saveEmpty.en])
    })

    await it('says that the saves cannot be read, and has nothing to pick then', async () => {
      const store = new StoreDouble()
      store.unreadable = true
      const g = await paused({ store })
      await g.pick('save')
      expect(g.card('2')).toStrictEqual([MENU_WORDS.savesUnreadable.en])
      expect(
        g
          .page()
          .rows.filter(({ kind }) => kind !== 'text')
          .map(({ id }) => id),
      ).toStrictEqual(['back'])
    })

    await it('is told of once: the next pause begins without it', async () => {
      const g = await paused()
      await g.pick('save')
      g.store.fail = SaveWrite.Failed
      await g.pick('1')
      g.engine.resumeRun()
      g.engine.pauseRun()
      await settled()
      await g.pick('save')
      expect(g.card('1')).toStrictEqual([MENU_WORDS.saveEmpty.en])
    })
  })

  await describe('another language while the pages are open', async () => {
    // Neither of the two the words are written in, so it is only there if the page was built for it.
    const inFrench = (rows: readonly MenuRow[] = []) =>
      rows.flatMap(({ details = [] }) => details).filter(({ text }) => typeof text === 'object' && text.fr)
    const french = inTimeOf('fr')

    for (const [slot, question] of [
      ['2', 'save-over'],
      ['3', 'save-damaged'],
    ]) {
      await it(`writes the times of "${question}" and of the cards below in it at once`, async () => {
        const g = await paused()
        g.data.languages = { default: 'en', others: ['de', 'fr'] }
        await g.pick('save')
        await g.pick(slot)
        const cards = () => g.menu()?.stack.find(({ id }) => id === 'save')?.rows
        expect([inFrench(g.page().rows).length, inFrench(cards()).length]).toStrictEqual([0, 0])
        g.engine.setPlayLocale('fr')
        expect(inFrench(g.page().rows).map(({ text }) => resolveText(text, 'fr', 'en'))).toStrictEqual([french])
        expect(inFrench(cards()).map(({ text }) => resolveText(text, 'fr', 'en'))).toStrictEqual([french, french])
        expect([g.page().id, g.cursorRow(), g.store.calls.join()]).toStrictEqual([question, 'back', 'list'])
      })
    }

    await it('draws nothing anew for an option that is not the language', async () => {
      const g = await paused()
      await g.pick('save')
      const { revision } = g.menu() as MenuStateComponent
      playerOptions(g.engine.excalibur).set({ volumeMaster: 0.2 })
      expect(g.menu()?.revision).toBe(revision)
    })
  })

  await describe('an answer that comes late', async () => {
    const held = async () => {
      const store = new StoreDouble()
      store.hold = true
      return paused({ store })
    }

    await it('fills the page that was opened before it, cursor where it is', async () => {
      const g = await held()
      await g.pick('save')
      expect(g.card('2')[0]).toBe(MENU_WORDS.oneMoment.en)
      g.page().cursor = 2
      await g.store.release()
      expect([g.card('2')[0], g.page().cursor]).toStrictEqual(['Mill', 2])
    })

    await it('changes no other page, and is there when the page is opened', async () => {
      const g = await held()
      await g.pick('save')
      popMenuPage(g.scene())
      const { revision } = g.menu() as MenuStateComponent
      await g.store.release()
      expect([g.page().id, g.menu()?.revision]).toStrictEqual(['pause', revision])
      await g.pick('save')
      expect(g.card('2')[0]).toBe('Mill')
    })

    await it('opens no menu after the pause or the run is over', async () => {
      for (const end of ['resumeRun', 'stop'] as const) {
        const g = await held()
        await g.pick('save')
        if (end === 'stop') g.engine.setRuntimeMode(false)
        else g.engine.resumeRun()
        await g.store.release()
        expect(g.menu()).toBe(null)
      }
    })

    await it('of a write shows on the card, also below the question of another one', async () => {
      const g = await paused()
      await g.pick('save')
      g.store.hold = true
      await g.pick('1')
      expect(g.card('1')[0]).toBe(MENU_WORDS.oneMoment.en)
      await g.pick('2')
      await g.store.release()
      await g.store.release()
      expect([g.page().id, g.cursorRow()]).toStrictEqual(['save-over', 'back'])
      expect(g.card('1')[0]).toBe('Room')
    })

    await it('is dropped when a later one overtook it', async () => {
      const g = await held()
      await g.pick('save')
      g.engine.events.emit(EngineEvent.SAVE_WRITTEN, { slotId: '1', savedAt: '', header: OLD })
      g.store.slots[0] = { slotId: '1', kind: 'ok', header: OLD }
      g.engine.events.emit(EngineEvent.SAVE_WRITTEN, { slotId: '1', savedAt: '', header: OLD })
      await g.store.release(2)
      expect(g.card('1')[0]).toBe('Mill')
      await g.store.release()
      await g.store.release()
      expect(g.card('1')[0]).toBe('Mill')
    })

    await it('of the save the game made by itself frees the card it was busy with', async () => {
      const g = await paused()
      const busy = SessionState.get(g.scene(), SaveCardsComponent)?.busy
      busy?.add('auto')
      g.engine.events.emit(EngineEvent.SAVE_WRITTEN, { slotId: 'auto', savedAt: '', header: OLD })
      expect(busy?.size).toBe(0)
    })

    await it('of a write after the run leaves nothing behind for the next one', async () => {
      const g = await paused()
      await g.pick('save')
      g.store.hold = true
      await g.pick('1')
      g.engine.setRuntimeMode(false)
      await g.store.release()
      expect(g.menu()).toBe(null)
      expect(SessionState.get(g.scene(), SaveCardsComponent)?.busy.size).toBe(0)
    })
  })
}
