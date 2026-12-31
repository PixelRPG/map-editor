/** The picture and the displays on the Look page: what it lists, what a choice writes, and the way back. */

import { describe, expect, it } from '@gjsify/unit'
import { applyUiSet, type GameProjectData, HUD_ANCHORS, UI_RESOLUTIONS, type UiSetPayload } from '@pixelrpg/engine'

import { lookPictureBox, lookPreviewSize } from '../widgets/game/look-preview.ts'
import { type LookScreenEdit, lookScreenModel } from './look-screen.model.ts'
import { editScreen } from './look-screen-edit.ts'
import type { UndoOffer } from './undo-toasts.ts'

const FULL = { stats: { enabled: true }, economy: { enabled: true } }

function rig(data: Pick<GameProjectData, 'gameSystems' | 'ui'>) {
  const sent: UiSetPayload[] = []
  const undos: UndoOffer[] = []
  const project = data as GameProjectData
  const store = {
    data: project,
    setUi: (edit: UiSetPayload) => {
      if (!applyUiSet(project, edit)) return false
      sent.push(edit)
      return true
    },
  }
  return {
    project,
    sent,
    undos,
    store,
    pick: (edit: LookScreenEdit) => editScreen(store, edit, (offer) => undos.push(offer)),
    model: () => lookScreenModel(project, 16),
  }
}

export default async () => {
  await describe('the picture on the Look page', async () => {
    await it('fills the screen until a size is picked, and says how many tiles each one shows', async () => {
      const { model } = rig({})
      expect(model().picture).toBe('fill')
      expect(model().sizes.map(({ columns, rows, about }) => [columns, rows, about])).toStrictEqual([
        [15, 10, false],
        [20, 11, true],
        [24, 14, true],
        [20, 15, false],
      ])
      expect(lookScreenModel({}, 32).sizes[0]).toStrictEqual({ id: '240x160', columns: 8, rows: 5, about: true })
    })

    await it('writes one step per choice, none for the same one, and goes back', async () => {
      const { pick, model, project, sent, undos } = rig({})
      pick({ kind: 'picture', size: 'fill' })
      expect(sent).toHaveLength(0)
      pick({ kind: 'picture', size: '320x240' })
      pick({ kind: 'picture', size: '320x240' })
      expect(project.ui).toStrictEqual({ screen: { zoom: 'fixed', resolution: '320x240' } } as never)
      expect([model().picture, model().drawn.size?.height]).toStrictEqual(['320x240', 240])
      pick({ kind: 'picture', size: 'fill' })
      expect([sent.length, undos.length, model().picture]).toStrictEqual([2, 2, 'fill'])
      undos[1].undo()
      expect(model().picture).toBe('320x240')
      undos[0].undo()
      expect(project.ui).toBe(undefined)
    })

    await it('marks no size for one it does not know, and the preset where none is named', async () => {
      expect(rig({ ui: { screen: { zoom: 'fixed', resolution: '1x1' } } }).model().picture).toBe('unknown')
      expect(rig({ ui: { screen: { zoom: 'fixed' } } }).model().picture).toBe('320x180')
    })
  })

  await describe('the displays on the Look page', async () => {
    await it('lists what the enabled game systems show, and nothing else', async () => {
      const ids = (data: Parameters<typeof rig>[0]) =>
        rig(data)
          .model()
          .displays.map(({ id }) => id)
      expect(ids({})).toStrictEqual(['health', 'gains', 'save-news', 'prompt', 'walk-hint'])
      expect(ids({ gameSystems: FULL })).toStrictEqual(['health', 'gains', 'save-news', 'gold', 'prompt', 'walk-hint'])
      expect(ids({ gameSystems: { carrying: { enabled: true } } })).toStrictEqual([
        ...['health', 'gains', 'save-news', 'prompt', 'walk-hint', 'other-prompt'],
      ])
      expect(ids({ ui: { hud: { gold: { anchor: 'top' } } } })).toStrictEqual([
        'health',
        'gains',
        'save-news',
        'prompt',
        'walk-hint',
      ])
    })

    await it('has the lines for several players only in a game for more than one', async () => {
      const lines = (players: number) =>
        rig({ gameSystems: { 'game-ui': { enabled: true, config: { players } } } })
          .model()
          .drawn.slots.map(({ id }) => id)
          .filter((id) => id === 'player-news' || id === 'together')
      const both = ['player-news', 'together']
      expect([1, 2, 4].map((players) => lines(players).sort())).toStrictEqual([[], both, both])
    })

    await it('draws hearts for as many as can play', async () => {
      const drawnFor = (players: number) =>
        rig({ gameSystems: { 'game-ui': { enabled: true, config: { players } } } }).model().drawn.players
      expect([rig({}).model().drawn.players, drawnFor(1), drawnFor(3)]).toStrictEqual([1, 1, 3])
    })

    await it('keeps a hidden display in the list and out of the preview', async () => {
      const { pick, model, project } = rig({ gameSystems: FULL })
      pick({ kind: 'display', id: 'gold', place: 'top-left' })
      pick({ kind: 'display', id: 'gold', shown: false })
      expect(project.ui?.hud).toStrictEqual({ gold: { hidden: true, anchor: 'top-left' } })
      expect(model().displays.find(({ id }) => id === 'gold')).toStrictEqual({
        id: 'gold',
        shown: false,
        place: 'top-left',
        places: HUD_ANCHORS,
      })
      expect(model().drawn.slots.map(({ id }) => id)).not.toContain('gold')
      pick({ kind: 'display', id: 'gold', shown: true })
      const places = model().drawn.slots.map(({ id, anchor }) => [id, anchor])
      expect(places.filter(([, anchor]) => anchor === 'top-left')).toStrictEqual([
        ['health', 'top-left'],
        ['gold', 'top-left'],
      ])
    })

    await it('leaves nothing in the project for what the game does anyway', async () => {
      const { pick, project } = rig({ gameSystems: FULL })
      pick({ kind: 'display', id: 'health', place: 'bottom' })
      pick({ kind: 'display', id: 'health', place: 'top-left' })
      expect(project.ui).toBe(undefined)
    })

    await it('offers the thing itself as a place where a display speaks of one', async () => {
      const { pick, model, project } = rig({ gameSystems: FULL })
      const prompt = () => model().displays.find(({ id }) => id === 'prompt')
      expect([prompt()?.place, prompt()?.places[0]]).toStrictEqual(['near', 'near'])
      pick({ kind: 'display', id: 'prompt', place: 'bottom' })
      expect(project.ui?.hud).toStrictEqual({ prompt: { anchor: 'bottom' } })
      expect(model().drawn.slots.find(({ id }) => id === 'prompt')?.near).toBeUndefined()
      pick({ kind: 'display', id: 'prompt', place: 'near' })
      expect([project.ui, prompt()?.place]).toStrictEqual([undefined, 'near'])
    })

    await it('goes back to the default in one step, without touching a system that is off', async () => {
      const gold = { anchor: 'bottom' } as const
      const { pick, model, project, sent, undos } = rig({
        gameSystems: { stats: { enabled: true } },
        ui: { hud: { gold, health: { hidden: true }, prompt: { anchor: 'top' } } },
      })
      expect(model().ownDisplays).toBe(true)
      pick({ kind: 'default-displays' })
      expect(project.ui?.hud).toStrictEqual({ gold })
      expect([model().ownDisplays, sent.length]).toStrictEqual([false, 1])
      undos[0].undo()
      expect(project.ui?.hud).toStrictEqual({ gold, health: { hidden: true }, prompt: { anchor: 'top' } })
    })

    await it('takes back its own display only', async () => {
      const { pick, project, store, undos } = rig({ gameSystems: FULL })
      pick({ kind: 'display', id: 'health', shown: false })
      // Somebody else in the session.
      store.setUi({ section: 'hud', value: { health: { hidden: true }, gold: { anchor: 'top' } } })
      undos[0].undo()
      expect(project.ui?.hud).toStrictEqual({ gold: { anchor: 'top' } })
    })

    await it('drops what is malformed in the file with the next choice', async () => {
      const hud = { health: { anchor: 'moon' }, gold: { hidden: true, later: 1 } } as never
      const { pick, model, project } = rig({ gameSystems: FULL, ui: { hud } })
      expect(model().displays[0]).toStrictEqual({
        id: 'health',
        shown: true,
        place: 'top-left',
        places: HUD_ANCHORS,
      })
      pick({ kind: 'display', id: 'gold', shown: true })
      expect(project.ui?.hud).toStrictEqual({ gold: { later: 1 } } as never)
    })

    await it('never lays out tiles of a size that is none', async () => {
      for (const size of [0.0001, 0, -16, 16.5, Number.NaN, Number.POSITIVE_INFINITY]) {
        expect(lookScreenModel({}, size)).toStrictEqual(lookScreenModel({}, 16))
      }
      expect(lookScreenModel({}, 8).tileSize).toBe(8)
    })

    await it('keeps the preview one size for every resolution, with the whole picture in it', async () => {
      for (const frame of ['phone', 'computer'] as const) {
        const sizes = Object.values(UI_RESOLUTIONS)
        expect(new Set(sizes.map((size) => JSON.stringify(lookPreviewSize(frame, size)))).size).toBe(1)
        for (const size of sizes) {
          const surface = lookPreviewSize(frame, size)
          const box = lookPictureBox(frame, size)
          expect(box.x > 0 && box.y >= 0).toBe(true)
          expect(box.x + box.width < surface.width && box.y + box.height < surface.height).toBe(true)
          expect(Math.abs(box.width / box.height - size.width / size.height) < 0.02).toBe(true)
        }
      }
    })
  })
}
