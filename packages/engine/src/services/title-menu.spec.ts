import { describe, expect, it } from '@gjsify/unit'
import { SaveDamage } from '../format/save-file.ts'
import type { MenuPage } from '../types/MenuPage.ts'
import { resolveText } from '../types/data/LocalizedText.ts'
import { SAVE_SLOT_IDS, type SaveHeader, type SaveSlotId, type SaveSlotInfo } from './save-store.ts'
import { coverCrop } from './title-backdrop.ts'
import { newestSave } from './save-offer-menu.ts'
import { titlePage } from './title-menu.ts'

const header = (over: Partial<SaveHeader> = {}): SaveHeader => ({
  projectId: 'p',
  projectName: 'P',
  savedAt: '2026-01-02T10:00:00.000Z',
  mapName: 'Mill',
  playTimeMs: 12 * 60_000,
  playerId: 'local',
  newer: false,
  ...over,
})
const ok = (slotId: SaveSlotId, over: Partial<SaveHeader> = {}): SaveSlotInfo => ({
  slotId,
  kind: 'ok',
  header: header(over),
})
const damaged = (slotId: SaveSlotId, damage = SaveDamage.Unreadable): SaveSlotInfo => ({
  slotId,
  kind: 'damaged',
  damage,
  older: null,
})
const slots = (...known: SaveSlotInfo[]) =>
  SAVE_SLOT_IDS.map((slotId) => known.find((slot) => slot.slotId === slotId) ?? ({ slotId, kind: 'empty' } as const))

/** Every row as "id: label | detail | …"; rows to be read in brackets. */
const said = ({ rows }: MenuPage, locale = 'en') =>
  rows.map(({ id, label, kind, details = [] }) => {
    const line = [label, ...details.map(({ text }) => text)].map((text) => resolveText(text, locale, 'en')).join(' | ')
    return kind === 'text' ? `[${line}]` : `${id}: ${line}`
  })

export default async () => {
  await describe('the save a title page goes on with', async () => {
    await it('is the newest of all four slots', async () => {
      const at = (savedAt: string | null) => ({ savedAt })
      const three = slots(
        ok('1', at('2026-01-02T10:00:00.000Z')),
        ok('3', at('2026-01-02T10:00:01Z')),
        ok('auto', at('2025-12-31T23:00:00.000Z')),
      )
      expect(newestSave(three)?.slotId).toBe('3')
      expect(newestSave(slots(ok('1'), ok('auto', at('2026-02-01T00:00:00.000Z'))))?.slotId).toBe('auto')
      expect(newestSave(slots(ok('1', at(null)), ok('2')))?.slotId).toBe('2')
      expect(newestSave(slots(ok('2', at(null))))?.slotId).toBe('2')
    })

    await it('is the newest that loads', async () => {
      const newer = { savedAt: '2026-05-01T00:00:00.000Z' }
      expect(newestSave(slots(damaged('1'), ok('2')))?.slotId).toBe('2')
      expect(newestSave(slots(ok('1', newer), ok('2')), new Set<SaveSlotId>(['1']))?.slotId).toBe('2')
      expect(newestSave(slots(damaged('1')))).toBeNull()
      expect(newestSave(null)).toBeNull()
    })
  })

  await describe('the title page', async () => {
    await it('has nothing to pick until the saves are known', async () => {
      const page = titlePage({ name: 'Mill valley', slots: null, quit: true })
      expect([page.title as string, said(page)]).toStrictEqual(['Mill valley', ['[One moment…]']])
    })

    await it('names the save it goes on with first, in both languages', async () => {
      const page = titlePage({ name: 'P', slots: slots(ok('auto')), quit: true })
      expect(page.cursor).toBe(0)
      expect(said(page)).toStrictEqual([
        'continue-game: Continue | Automatic save | Mill | 12 minutes',
        'new-game: New game',
        'quit: Quit',
      ])
      expect(said(page, 'de')).toStrictEqual([
        'continue-game: Weiterspielen | Automatisch gespeichert | Mill | 12 Minuten',
        'new-game: Neues Spiel',
        'quit: Aufhören',
      ])
      const newer = titlePage({ name: 'P', slots: slots(ok('1', { newer: true, mapName: '' })) })
      expect(said(newer)[0]).toBe('continue-game: Continue | Slot 1 | 12 minutes | From a newer version of the game')
    })

    await it('has no row that does nothing', async () => {
      expect(said(titlePage({ name: 'P', slots: slots() }))).toStrictEqual(['new-game: New game'])
      expect(said(titlePage({ name: 'P', slots: [] }))).toStrictEqual(['new-game: New game'])
      const all = titlePage({ name: 'P', slots: [], options: true, credits: true, quit: true })
      const [game, options, quit] = ['new-game: New game', 'options: Options', 'quit: Quit']
      expect(said(all)).toStrictEqual([game, options, 'credits: Credits', quit])
      expect(said(all, 'de')[2]).toBe('credits: Mitwirkende')
    })

    await it('tells of every save that does not load, below what can be picked', async () => {
      const all = slots(damaged('1'), ok('2'), ok('3'), damaged('auto', SaveDamage.OtherGame))
      const page = titlePage({ name: 'P', slots: all, failed: new Set<SaveSlotId>(['2']), quit: true })
      expect(said(page)).toStrictEqual([
        'continue-game: Continue | Slot 3 | Mill | 12 minutes',
        'new-game: New game',
        'quit: Quit',
        '[Slot 1 | This save is damaged]',
        '[Slot 2 | This save could not be opened]',
        '[Automatic save | This save is from another game]',
      ])
    })

    await it('keeps its lines while the save loads', async () => {
      const input = { name: 'P', slots: slots(ok('1')) }
      const [row] = titlePage({ ...input, begun: '1' }).rows
      expect(row.details?.length).toBe(titlePage(input).rows[0].details?.length)
      expect(resolveText(row.details?.[0].text, 'en', 'en')).toBe('One moment…')
    })

    await it('offers to look again where the saves could not be read', async () => {
      expect(said(titlePage({ name: 'P', slots: null, unreadable: true }))).toStrictEqual([
        'look-again: Look for saves again | The saves could not be read',
        'new-game: New game',
      ])
    })
  })

  await describe('the picture behind the title page', async () => {
    await it('fills the surface from its middle in its own shape', async () => {
      const picture = { width: 320, height: 180 }
      expect(coverCrop(picture, { width: 1280, height: 720 })).toStrictEqual({ x: 0, y: 0, ...picture })
      expect(coverCrop(picture, { width: 360, height: 640 })).toStrictEqual({
        x: 109.375,
        y: 0,
        width: 101.25,
        height: 180,
      })
      expect(coverCrop({ width: 100, height: 200 }, { width: 200, height: 100 })).toStrictEqual({
        x: 0,
        y: 75,
        width: 100,
        height: 50,
      })
    })
  })
}
