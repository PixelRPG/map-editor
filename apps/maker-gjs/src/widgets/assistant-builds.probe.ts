/** The widget half of `assistant-builds.gl.probe.spec.ts`, loaded lazily so no other bundle sees `gi://`. */

import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import type Adw from '@girs/adw-1'
import Gtk from '@girs/gtk-4.0'
import { type ItemDefinition, type MapData, SwimSystem } from '@pixelrpg/engine'
import { until } from '@pixelrpg/engine/until'
import { type Engine, finishTyping } from '@pixelrpg/gjs'

import type { BuiltStep } from '../services/built-step.ts'
import { paintedBetween } from '../services/painted-between.ts'
import type { ProjectStore } from '../services/project-store.ts'
import type { ChangedRecord } from '../services/step-records.ts'
import { openGame, settle } from './every-page.probe.ts'
import type { Size } from './every-page.probe.ts'
import { together } from './typing-together.probe.ts'

export { hasGl } from './stop-keeps-the-place.probe.ts'

interface Parts {
  readonly _engineCtl: { readonly engine: Engine | null }
  readonly _library_view: { readonly castView: { readonly hasActive: boolean } }
  readonly _friendsInRun: { readonly door: object }
  readonly _ownRun: { readonly building: { readonly isOn: boolean } }
  readonly _projectStore: ProjectStore
  readonly _router: { readonly currentView: string; setView(view: string): void }
  readonly _toasts: { readonly _liveToasts: ReadonlySet<Adw.Toast> }
  readonly _scene_editor_view: { sayStep(sentence: string): void }
}

const all = (widget: Gtk.Widget | null): Gtk.Widget[] => {
  const found = widget ? [widget] : []
  for (let child = widget?.get_first_child(); child; child = child.get_next_sibling()) found.push(...all(child))
  return found
}

/** What the messages say, each with its buttons. */
function messagesIn({ _toasts }: Parts): string[][] {
  return [..._toasts._liveToasts].map((toast) => {
    const inside = all(toast.get_custom_title())
    const words = inside.find((one) => one instanceof Gtk.Label)
    const buttons = inside.flatMap((one) => (one instanceof Gtk.Button ? (one.label ?? '') : []))
    return [words instanceof Gtk.Label ? words.label : (toast.title ?? ''), ...buttons, toast.buttonLabel ?? '']
  })
}

/** Press a button of the message. */
function press({ _toasts }: Parts, label: string): void {
  const toast = [..._toasts._liveToasts].at(-1)
  if (!toast) throw new Error(`no message to press ${label} in`)
  const buttons = all(toast.get_custom_title()).flatMap((one) => (one instanceof Gtk.Button ? one : []))
  const button = buttons.find((one) => one.label === label)
  if (button) button.emit('clicked')
  else toast.emit('button-clicked')
  settle()
}

/** A call that lays a tile of the map once more at `tiles` of its first layer, with `more` on top. */
export function pathOn(
  store: ProjectStore,
  mapId: string,
  why: string,
  tiles: [number, number][],
  more?: (map: MapData) => void,
) {
  const before = store.mapNow(mapId)
  if (!before) throw new Error(`no map ${mapId}`)
  const after = structuredClone(before)
  const [layer] = after.layers
  const [{ spriteSetId, spriteId }] = layer.sprites ?? []
  const isThere = ({ x, y }: { x: number; y: number }) => tiles.some(([column, row]) => column === x && row === y)
  layer.sprites = [
    ...(layer.sprites ?? []).filter((one) => !isThere(one)),
    ...tiles.map(([x, y]) => ({ x, y, spriteSetId, spriteId: spriteId + 1 })),
  ]
  more?.(after)
  const painted = paintedBetween(before, after)
  return { why, painted: painted ? [painted] : [], places: [], records: [], systems: [] } satisfies BuiltStep
}

const ROW = (y: number): [number, number][] => [
  [4, y],
  [5, y],
  [6, y],
]

/** An assistant makes three calls while somebody looks at the village: two there and one in the garden. */
export async function threeCalls(size?: Size, shot: (name: string) => Promise<void> = async () => {}) {
  const { window, parts: all_, act, close } = await openGame(size)
  const parts = all_ as unknown as Parts
  const store = parts._projectStore
  const engine = () => parts._engineCtl.engine
  const build = (mapId: string, why: string, y: number) =>
    window.assistant.do({ do: 'build', step: pathOn(store, mapId, why, ROW(y)) })
  const where = () => [parts._router.currentView, engine()?.currentMapId]
  const said: string[] = []
  const { sayStep } = parts._scene_editor_view
  parts._scene_editor_view.sayStep = function (sentence) {
    said.push(sentence)
    sayStep.call(this, sentence)
  }
  try {
    act('open-scene-by-id', 'village')
    await until(() => engine()?.currentMapId === 'village' && store.liveEngine()?.whenSettled() === null)
    const maps = () =>
      JSON.stringify(['village', 'garden'].map((id) => store.mapNow(id)?.layers[0].sprites?.length && store.mapNow(id)))
    const before = maps()
    const outcomes = [
      await build('village', 'a path to the well', 20),
      await build('village', 'a fence', 21),
      await build('garden', 'beds', 5),
    ]
    const calls = messagesIn(parts)
    const stayed = where()
    await shot('1-message')
    press(parts, 'Show me')
    await until(() => engine()?.currentMapId === 'garden' && store.liveEngine()?.whenSettled() === null)
    const shown = where()
    await shot('2-show-me')
    press(parts, 'Undo')
    const next = messagesIn(parts)
    act('open-scene-by-id', 'village')
    await until(() => engine()?.currentMapId === 'village' && store.liveEngine()?.whenSettled() === null)
    act('undo')
    const afterArrow = messagesIn(parts)
    await shot('3-undone')
    act('redo')
    act('undo')
    act('undo')
    return { outcomes, calls, stayed, shown, next, afterArrow, said, isAsBefore: maps() === before }
  } finally {
    close()
  }
}

const BELL = { id: 'bell', name: 'Bell', kind: 'thing' } as ItemDefinition
const ROPE = { ...BELL, id: 'rope', name: 'Rope' } as ItemDefinition
const NOTHING: BuiltStep = { why: '', painted: [], places: [], records: [], systems: [] }
const comes = (item: ItemDefinition): ChangedRecord => ({ list: 'items', id: item.id, before: null, after: item })

/** Somebody types a new name on the page of a person while an assistant gives that person something to say. */
export async function whileSomebodyTypes(size?: Size, shot: (name: string) => Promise<void> = async () => {}) {
  const { window, parts: all_, act, close } = await openGame(size)
  const parts = all_ as unknown as Parts
  const store = parts._projectStore
  const build = (why: string, ...records: ChangedRecord[]) =>
    window.assistant.do({ do: 'build', step: { ...NOTHING, why, records } })
  const owl = () => store.findEntity('owl')
  const fieldWith = (text: string) =>
    all(window).find((one): one is Gtk.Text => one instanceof Gtk.Text && one.get_mapped() && one.text === text)
  try {
    act('library-chip', 'characters')
    await until(() => parts._library_view.castView.hasActive)
    const before = owl()
    if (!before) throw new Error('no owl')
    act('open-character', 'owl')
    await until(() => fieldWith(before.name) !== undefined)
    const field = fieldWith(before.name) as Gtk.Text
    field.grab_focus()
    field.set_text('Old ow')
    const talk = { type: 'dialogue', lines: ['Hoo!'] }
    const after = { ...before, components: [...before.components.filter(({ type }) => type !== 'dialogue'), talk] }
    const outcome = await build('the owl says more', {
      list: 'entityLibrary',
      id: 'owl',
      before,
      after,
    } as ChangedRecord)
    settle()
    const typed = fieldWith('Old ow')?.text
    await shot('4-typing')
    fieldWith('Old ow')?.set_text('Old owl')
    finishTyping(window)
    await until(() => owl()?.name === 'Old owl')
    const says = owl()?.components.find(({ type }) => type === 'dialogue')
    await build('a bell', comes(BELL))
    const stayed = parts._router.currentView
    press(parts, 'Show me')
    await until(() => fieldWith('Bell') !== undefined)
    await shot('5-item')
    const shown = parts._router.currentView
    window.get_visible_dialog()?.force_close()
    press(parts, 'Undo')
    const isBellGone = !store.items().some(({ id }) => id === BELL.id)
    press(parts, 'Undo')
    const isBack = !owl()?.components.some(({ type }) => type === 'dialogue')
    return { outcome, typed, says, stayed, shown, name: owl()?.name, isBellGone, isBack }
  } finally {
    close()
  }
}

/** Friends play the game while somebody and an assistant build in it. */
export async function besideFriendsInRun() {
  const {
    window,
    parts: all_,
    act,
    close,
  } = await openGame(undefined, ({ gameSystems }, folder) => {
    delete gameSystems?.swimming
    // The words the game begins with: no part of it comes on while somebody reads them.
    const file = join(folder, 'maps', 'village.json')
    const map = JSON.parse(readFileSync(file, 'utf8')) as MapData
    map.objectPlacements = map.objectPlacements?.filter(({ id }) => id !== 'p-first-look')
    writeFileSync(file, JSON.stringify(map))
  })
  const parts = all_ as unknown as Parts
  const store = parts._projectStore
  const engine = () => parts._engineCtl.engine
  try {
    act('open-scene-by-id', 'village')
    await until(() => engine()?.currentMapId === 'village')
    act('play')
    await until(() => engine()?.isPlayedHere() === true)
    const me = engine()?.excalibur?.localPlayerId ?? ''
    engine()?.excalibur?.setSeats([
      { playerId: me, source: { kind: 'keyboard', part: 'whole' } },
      { playerId: 'player-2', source: { kind: 'line', name: 'Mia' } },
    ])
    Object.defineProperty(parts._friendsInRun.door, 'hasFriendsIn', { configurable: true, value: true })
    act('play')
    await until(() => parts._ownRun.building.isOn)
    const village = () => JSON.stringify(store.mapNow('village'))
    const before = village()
    // The window has just said that the friends keep playing.
    const greeting = messagesIn(parts).length
    const roof = pathOn(store, 'village', 'a roof', ROW(20), (map) => {
      map.layers.push({ ...map.layers[0], id: 'roof', name: 'Roof', sprites: [] })
    })
    const swims = () => engine()?.excalibur?.excalibur.currentScene.world.systemManager.get(SwimSystem) != null
    const couldSwim = swims()
    const needsMore = await window.assistant.do({
      do: 'build',
      step: { ...NOTHING, why: 'a rope', records: [comes(ROPE)], systems: ['swimming'] },
    })
    await until(swims)
    const canSwim = swims()
    const built = await window.assistant.do({ do: 'build', step: roof })
    const hasRoof = store.mapNow('village')?.layers.some(({ id }) => id === 'roof')
    const bell = await window.assistant.do({ do: 'build', step: { ...NOTHING, why: 'a bell', records: [comes(BELL)] } })
    const calls = messagesIn(parts).slice(greeting)
    press(parts, 'Undo')
    const isBellGone = !store.items().some(({ id }) => id === BELL.id)
    press(parts, 'Undo')
    return { couldSwim, needsMore, canSwim, built, hasRoof, bell, calls, isBellGone, isUndone: village() === before }
  } finally {
    delete (parts._friendsInRun.door as { hasFriendsIn?: boolean }).hasFriendsIn
    close()
  }
}

/** A friend has the same map open in their app. */
export async function besideFriendWhoBuilds() {
  const both = await together()
  await both.openRoom()
  const parts = both.internals as unknown as Parts
  const store = parts._projectStore
  const places = (who: 'me' | 'friend') =>
    both.room(who).objectPlacements?.map(({ id, tileX, tileY }) => `${id} ${tileX},${tileY}`)
  const thing = store.mapNow('room')?.objectPlacements?.[0]
  if (!thing) throw new Error('nothing in the room')
  const from = JSON.parse(JSON.stringify(thing))
  const step: BuiltStep = {
    why: 'more room',
    painted: [],
    places: [{ mapId: 'room', id: from.id, before: from, after: { ...from, tileX: 4, tileY: 3 } }],
    records: [],
    systems: [],
  }
  const before = places('friend')
  const built = await both.window.assistant.do({ do: 'build', step })
  await until(() => places('friend')?.includes(`${from.id} 4,3`) === true)
  const calls = messagesIn(parts)
  const isSame = JSON.stringify(places('me')) === JSON.stringify(places('friend'))
  press(parts, 'Undo')
  await until(() => JSON.stringify(places('friend')) === JSON.stringify(before))
  await both.close()
  return { built, calls, isSame }
}
