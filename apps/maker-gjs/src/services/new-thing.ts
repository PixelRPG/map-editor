/**
 * What "Create" in the New thing chooser does to a project: the thing from
 * its template, with the starter pack's picture, and the game system it
 * needs switched on. The matching way back is returned with it.
 *
 * The translator is passed in: importing `gettext` here would pull `gi` into
 * the node test bundle.
 */

import {
  type ActionData,
  BUILT_IN_GAME_SYSTEMS,
  type EntityDefinition,
  findItemUsages,
  type FlagData,
  type GameProjectData,
  type GameSystemSpec,
  heroIds,
  type ItemDefinition,
  LOCKED_WORDS,
  type MapData,
  N_,
  newItemId,
  newText,
  textLanguages,
} from '@pixelrpg/engine'
import { withChoice } from './behaviour-choice.ts'
import { withCastMembership } from './cast-membership.ts'
import {
  type FightingChange,
  type FightingReport,
  FIGHTING,
  type HeroKitStore,
  readyForEnemy,
  turnSystemOn,
} from './hero-kit.ts'
import { carriedWhenNew, type TagsOf } from './carried-things.ts'
import {
  CHEST_TEMPLATE_ID,
  DOOR_OPEN_FLAG,
  findEntityTemplate,
  type EntityTemplate,
  GATE_BY_SWITCH,
  LOCK_TEMPLATE_ID,
  type OfferedTemplate,
  PERSON_TEMPLATE_ID,
  SWITCH_TEMPLATE_ID,
} from './entity-templates.ts'
import { newFlag } from './flags-edit.ts'
import { isWeapon, newItem as itemCalled, NEW_WEAPON_STRENGTH } from './new-item.ts'
import { nextThingName } from './new-thing-draft.ts'
import { switchesIn } from './openers.ts'
import { type ProjectStore, uniqueIdFrom } from './project-store.ts'
import type { StarterPack, ThingPictureIds } from './starter-packs.ts'
import type { UndoOffer } from './undo-toasts.ts'

/** The part of the {@link ProjectStore} a new thing is written through. */
export type NewThingStore = Pick<
  ProjectStore,
  | 'data'
  | 'idMark'
  | 'flags'
  | 'upsertFlag'
  | 'removeFlag'
  | 'items'
  | 'upsertItem'
  | 'removeItem'
  | 'upsertEntity'
  | 'removeEntity'
  | 'takenThingIds'
  | 'mapsWith'
> &
  HeroKitStore

/** What the chooser's name page settled on; without an answer the template's own stands. */
export interface NewThingChoices {
  readonly name?: string
  /** One of {@link choicesFor} the template. */
  readonly behaviour?: string
  /**
   * The item that opens a new gate, or that a new thing to pick up gives; without one it is made along with it.
   * What is in a new chest; without one the chest waits for it.
   */
  readonly itemId?: string
  /** The flag of the switch that opens a new gate, `''` for a switch made along with it. Without one an item opens it. */
  readonly switchFlag?: string
  /** What a new weapon adds to every hit. */
  readonly strength?: number
  /** The name of an item to make for a new chest. */
  readonly newItem?: string
  /** What that item looks like. */
  readonly newItemPicture?: ThingPicture
  /** Id of the starter pack whose figure a new person or enemy wears; without one, any that fits. */
  readonly figure?: string
  /** A picture that was chosen, or that fits the name; it is in the project by now and goes before any figure and any item's picture. */
  readonly picture?: ThingPicture
  /** What a picture shows, for what stays behind when somebody lifts the thing. */
  readonly tagsOf?: TagsOf
}

export interface CreatedThing extends UndoOffer {
  readonly id: string
  /** The game system this creation switched on, if it did. */
  readonly turnedOn: GameSystemSpec | null
  /** What a new enemy changed besides, or `null` when everything was ready for it. */
  readonly fighting: FightingChange | null
  /** The key or the switch that was made along with a gate, if one was. */
  readonly keyThingId: string | null
  /** Take out again all that was made, and switch off what was switched on for it. */
  undo(): void
}

export interface ThingPicture {
  spriteSetId: string
  ids: ThingPictureIds
}

/**
 * The picture a pack of this project has for `templateId`, from the pack
 * `figure` if that is one of them; `null` without any.
 */
export function thingPicture(
  packs: readonly StarterPack[],
  project: Pick<GameProjectData, 'spriteSets'>,
  templateId: string,
  figure?: string,
): ThingPicture | null {
  const present = new Set(project.spriteSets.map((set) => set.id))
  const fitting = packs.filter((pack) => pack.pictures[templateId] && present.has(pack.id))
  const pack = fitting.find(({ id }) => id === figure) ?? fitting[0]
  return pack ? { spriteSetId: pack.id, ids: pack.pictures[templateId] } : null
}

/** A fresh entity from `template`, sharing nothing with it. */
export function seedThing(
  id: string,
  template: EntityTemplate,
  name: string,
  picture: ThingPicture | null,
): EntityDefinition {
  const entity: EntityDefinition = {
    id,
    name,
    components: structuredClone(template.components),
    ...(template.states ? { states: structuredClone(template.states) } : {}),
    editorData: {
      template: template.id,
      icon: template.icon,
      ...(template.category ? { category: template.category } : {}),
    },
  }
  if (!picture) return entity
  const [shut, open = shut] = picture.ids
  const paint = (components: EntityDefinition['components'], spriteId: number) => {
    for (const component of components) {
      if (component.type === 'visual') Object.assign(component, { spriteSetId: picture.spriteSetId, spriteId })
    }
  }
  paint(entity.components, shut)
  const isOther = (id: string) => id === 'open' || id === 'on'
  for (const state of entity.states ?? []) paint(state.components ?? [], isOther(state.id) ? open : shut)
  return entity
}

/** The things in the library that need a component of `system`. Who a player is is none: they only follow the enemies. */
function usersOf(system: GameSystemSpec | undefined, project: GameProjectData): string[] {
  const heroes = heroIds(project)
  const owned = new Set(system?.components.map((spec) => spec.type))
  return (project.entityLibrary ?? [])
    .filter(({ id, components }) => !heroes.has(id) && components.some(({ type }) => owned.has(type)))
    .map(({ id }) => id)
}

/** `entity` with `itemId`, which opens a gate or lies in a chest: every step and condition that names no item yet names this one. */
function withItem(entity: EntityDefinition, itemId: string): EntityDefinition {
  const fill = (key: string, value: unknown) => (key === 'itemId' && value === '' ? itemId : value)
  return JSON.parse(JSON.stringify(entity, fill)) as EntityDefinition
}

/** `parts` with `flag` in every place that names none yet: what a switch sets, and what its gate waits for. */
function withFlag<T>(parts: T, flag: string): T {
  return JSON.parse(JSON.stringify(parts, (key, value) => (key === 'flag' && value === '' ? flag : value))) as T
}

/** What the packs call the picture of a gate's key. */
export const KEY_PICTURE = 'key'

/** The template of a thing to pick up. */
export const ITEM_TEMPLATE_ID = 'item'

/** The template of something to pick up that is held in the hand. */
export const WEAPON_TEMPLATE_ID = 'weapon'

/** Whether a new `templateId` gives an item that is chosen or made along with it. */
export function givesItem(templateId: string): boolean {
  return templateId === ITEM_TEMPLATE_ID || templateId === WEAPON_TEMPLATE_ID
}

/** Whether a new `templateId` gets a key of its own. */
export function makesKey(templateId: string, choices?: NewThingChoices): boolean {
  return templateId === LOCK_TEMPLATE_ID && !choices?.itemId && choices?.switchFlag === undefined
}

/** Whether a new `templateId` gets a switch of its own. */
export function makesSwitch(templateId: string, choices?: NewThingChoices): boolean {
  return templateId === LOCK_TEMPLATE_ID && choices?.switchFlag === ''
}

/**
 * The key a new gate starts on: the first one nothing asks for yet. One key
 * opens one gate, so without such a key the gate gets a new one. An item that
 * was made in a talk with the picture of a key is one as well, after the others.
 */
export function freeKey(
  data: GameProjectData,
  maps: readonly MapData[],
  packs: readonly StarterPack[],
): string | undefined {
  const usages = findItemUsages(data, maps)
  const isAsked = (id: string) => usages.get(id)?.some(({ via }) => via === 'has-item') ?? false
  const isDrawnAsKey = ({ icon }: ItemDefinition) =>
    packs.some(({ id, pictures }) => icon?.spriteSetId === id && pictures[KEY_PICTURE]?.includes(icon.spriteId))
  const free = data.items?.filter(({ id }) => !isAsked(id)) ?? []
  return (free.find(({ kind }) => kind === 'key') ?? free.find(isDrawnAsKey))?.id
}

/**
 * The thing that gives `itemId`, for a gate that waits for that item: one of the
 * library, as long as the hero can get the item nowhere yet. `null` = nothing to hide.
 */
export function thingToHide(data: GameProjectData, maps: readonly MapData[], itemId: string): string | null {
  const usages = findItemUsages(data, maps).get(itemId) ?? []
  const placed = new Set(maps.flatMap(({ objectPlacements = [] }) => objectPlacements.map(({ defId }) => defId)))
  const lies = usages.filter(({ via }) => via === 'item-component')
  const isGiven = usages.some(
    ({ via }) => via === 'give-item' || via === 'hostile-drop' || via === 'inside' || via === 'shop',
  )
  if (isGiven || lies.some(({ mapId, owner }) => mapId !== null || placed.has(owner.id))) return null
  return lies[0]?.owner.id ?? null
}

export interface MadeKey {
  item: ItemDefinition
  thing: EntityDefinition
}

export interface MadeSwitch {
  flag: FlagData
  thing: EntityDefinition
}

/** The switch that sets `flag` and wants a place, as long as it stands on no map; `null` = nothing to place. */
export function switchToPlace(data: GameProjectData, maps: readonly MapData[], flag: string): string | null {
  const own = switchesIn(data.entityLibrary ?? [], data.flags ?? []).filter((one) => one.flag === flag)
  const isPlaced = own.some(({ thingId }) =>
    maps.some(({ objectPlacements = [] }) => objectPlacements.some(({ defId }) => defId === thingId)),
  )
  return isPlaced ? null : (own[0]?.thingId ?? null)
}

/** What the switch called `name` sets, for the whole game: the gate it opens may stand on another map. */
function newSwitchFlag(store: NewThingStore, name: string, translate: (msgid: string) => string): FlagData {
  // Translators: what the game remembers of a switch; %s is the name of the switch.
  const remembers = translate(N_('%s is on')).replace('%s', () => name)
  const flag = newFlag(store.flags(), remembers, 'yes-no', 'game', store.idMark())
  store.upsertFlag(flag)
  return flag
}

/** A switch of its own for a new gate, and the flag it sets. */
export function makeSwitch(
  store: NewThingStore,
  data: GameProjectData,
  packs: readonly StarterPack[],
  translate: (msgid: string) => string,
): MadeSwitch | null {
  const template = findEntityTemplate(SWITCH_TEMPLATE_ID, data)
  if (!template) return null
  const taken = (data.entityLibrary ?? []).map((entity) => entity.name)
  const name = nextThingName(translate(template.label), taken)
  const flag = newSwitchFlag(store, name, translate)
  const id = uniqueIdFrom(name, store.takenThingIds(), 'switch', store.idMark())
  const thing = withFlag(seedThing(id, template, name, thingPicture(packs, data, template.id)), flag.id)
  store.upsertEntity(thing, 'objects')
  return { flag, thing }
}

/** A key of its own for a new gate: the item, and the thing on the map that gives it. */
export function makeKey(
  store: NewThingStore,
  data: GameProjectData,
  packs: readonly StarterPack[],
  translate: (msgid: string) => string,
): MadeKey | null {
  const template = findEntityTemplate(ITEM_TEMPLATE_ID, data)
  if (!template) return null
  const picture = thingPicture(packs, data, KEY_PICTURE)
  const library = data.entityLibrary ?? []
  const taken = [...library.map((e) => e.name), ...store.items().flatMap((i) => namesOf(i))]
  const name = nextThingName(translate(N_('Key')), taken)
  const made = store.upsertItem({
    id: newItemId(store.items(), name, store.idMark()),
    name: newText(name, textLanguages(data)),
    kind: 'key',
    ...(picture ? { icon: { spriteSetId: picture.spriteSetId, spriteId: picture.ids[0] } } : {}),
  })
  if (!made) return null
  const id = uniqueIdFrom(name, store.takenThingIds(), 'key', store.idMark())
  const thing = seedThing(id, template, name, picture)
  const giving = thatGives(thing, made.item)
  store.upsertEntity(giving, 'objects')
  return { item: made.item, thing: giving }
}

/** The flag with which a door or a gate remembers that it was opened. It comes into the game with the first one that needs it. */
export function openFlag(
  store: { flags(): readonly FlagData[]; upsertFlag(flag: FlagData): unknown },
  translate: (msgid: string) => string,
  own: FlagData = DOOR_OPEN_FLAG,
): string {
  const { id, name } = own
  if (!store.flags().some((flag) => flag.id === id)) store.upsertFlag({ ...own, name: translate(name) })
  return id
}

/** The question of a gate that the switch with `flag` opens, for a door that is to ask the same. */
export function switchActions(flag: string): readonly ActionData[] {
  return [
    {
      id: 'a-if',
      type: 'if',
      condition: { type: 'flag-is', flag, equals: true },
      // biome-ignore lint/suspicious/noThenProperty: the authored JSON key of an `if` block.
      then: [],
      // The game adds that something else opens it, so the words fit a key as well.
      otherwise: [{ id: 'a-shut', type: 'show-text', text: { ...LOCKED_WORDS } }],
    },
  ]
}

/** The list of a gate that `itemId` opens, for a door that is to ask the same and to remember it in `flag`. */
export function gateActions(data: GameProjectData, itemId: string, flag?: string): readonly ActionData[] {
  const gate = findEntityTemplate(LOCK_TEMPLATE_ID, data)
  if (!gate) return []
  const { components } = withItem(seedThing('', gate, '', null), itemId)
  const actions = (components.find(({ type }) => type === 'actions')?.actions ?? []) as ActionData[]
  if (!flag) return actions
  const remember = (step: ActionData) => (step.type === 'set-flag' ? { ...step, flag } : step)
  // biome-ignore lint/suspicious/noThenProperty: the authored JSON key of an `if` block.
  return actions.map((step) => (step.type === 'if' ? { ...step, then: step.then.map(remember) } : step))
}

/** `thing`, picked up as `item` and looking like it unless it `keepsLook`. */
function thatGives(thing: EntityDefinition, { id, icon }: ItemDefinition, keepsLook = false): EntityDefinition {
  const components = thing.components.map((component) => {
    if (component.type === 'item') return { ...component, itemId: id }
    return component.type === 'visual' && icon && !keepsLook ? { ...component, ...icon } : component
  })
  return { ...thing, components }
}

interface MadeItem {
  readonly item: ItemDefinition
  readonly isNew: boolean
}

/**
 * What a thing called `name` gives: the item that was chosen, the one that
 * already has that name, or a new one. Without this the thing had a name and
 * gave nothing until somebody found the second place to say what it is. With a
 * `strength` it is a weapon, and an item that only has the name is none.
 */
function itemFor(
  store: NewThingStore,
  data: GameProjectData,
  {
    name,
    itemId,
    picture,
    strength,
  }: { name: string; itemId?: string; picture: ThingPicture | null; strength?: number },
): MadeItem | null {
  const same = (a: string) => a.trim().toLocaleLowerCase() === name.trim().toLocaleLowerCase()
  const items = store.items()
  const fits = (item: ItemDefinition) => strength === undefined || isWeapon(item)
  const known = items.find(({ id }) => id === itemId) ?? items.find((item) => fits(item) && namesOf(item).some(same))
  if (known) return { item: known, isNew: false }
  const made = store.upsertItem(
    itemCalled(items, name, {
      languages: textLanguages(data),
      mark: store.idMark(),
      picture: picture && { spriteSetId: picture.spriteSetId, spriteId: picture.ids[0] },
      strength,
    }),
  )
  return made && { item: made.item, isNew: true }
}

function namesOf({ name }: ItemDefinition): string[] {
  return typeof name === 'string' ? [name] : Object.values(name)
}

/** What everything that is made for one new thing goes through. */
interface Making {
  readonly store: NewThingStore
  readonly data: GameProjectData
  readonly packs: readonly StarterPack[]
  readonly translate: (msgid: string) => string
}

/**
 * Create a thing in the project. `null` without a project or for a
 * template it is not offered.
 */
export function createThing(
  store: NewThingStore,
  packs: readonly StarterPack[],
  templateId: string,
  translate: (msgid: string) => string,
  choices: NewThingChoices = {},
): CreatedThing | null {
  const data = store.data
  if (!data) return null
  const template: OfferedTemplate | undefined = findEntityTemplate(templateId, data)
  if (!template) return null
  const making: Making = { store, data, packs, translate }
  const name = choices.name ?? translate(template.label)
  const picture = choices.picture ?? thingPicture(packs, data, template.id, choices.figure)

  // Before the thing: a peer must know the system when the thing arrives, and the rest as well.
  const system = systemFor(making, template)
  const opener = openerFor(making, template.id, choices)
  const id = uniqueIdFrom(template.label, store.takenThingIds(), 'object', store.idMark())
  const flags = flagsFor(making, template, name, choices)
  const gives = itemGivenBy(making, template.id, name, picture, choices)

  const isBySwitch = opensBySwitch(template.id, choices)
  const seed = seedThing(id, isBySwitch ? { ...template, ...GATE_BY_SWITCH } : template, name, picture)
  const flag = isBySwitch ? opener?.flag || choices.switchFlag : flags.own
  const seeded = withItsItem(flag ? withFlag(seed, flag) : seed, template.id, gives, opener, choices)
  const chosen = choices.behaviour ? withChoice(seeded, choices.behaviour) : seeded
  // Somebody is looked for among the characters, wherever they were made. That page cannot show one without a picture.
  const listed = template.id === PERSON_TEMPLATE_ID && picture ? withCastMembership(chosen, true) : chosen
  store.upsertEntity(carriedWhenNew(listed, data, choices.tagsOf ?? (() => [])), 'objects')

  return {
    id,
    turnedOn: system.turnedOn,
    fighting: system.fighting,
    keyThingId: opener?.thingId ?? null,
    left() {
      if (store.data !== data) return null
      const made = (data.entityLibrary ?? []).filter((entity) => [id, opener?.thingId].includes(entity.id))
      // On a map it is work of its own by now, which the undo would leave without its thing.
      const maps = made.map((entity) => store.mapsWith(entity.id))
      return JSON.stringify([made, ...system.left(), maps])
    },
    undo() {
      // The toast can outlive its project.
      if (store.data !== data) return
      store.removeEntity(id, 'objects')
      opener?.undo()
      if (gives?.isNew) store.removeItem(gives.item.id)
      flags.undo()
      system.undo()
    },
  }
}

/** Switch on what a thing from `template` needs, and for an enemy ready the hero as well. */
function systemFor({ store, data }: Making, template: OfferedTemplate) {
  const turnedOn = template.turnsOn ?? null
  const isEnemy = template.components.some((component) => component.type === 'hostile')
  const system = isEnemy ? BUILT_IN_GAME_SYSTEMS[FIGHTING] : (turnedOn ?? undefined)
  const users = usersOf(system, data)
  const fighting: FightingReport | null = isEnemy ? readyForEnemy(store) : null
  const undoSystem = fighting?.undo ?? (turnedOn && !isEnemy ? turnSystemOn(store, turnedOn.id) : null)
  return {
    turnedOn,
    fighting: fighting && { turnedOn: fighting.turnedOn, hero: fighting.hero },
    /** Who needs the system, and how it is switched: what a later change is seen by. */
    left: () => [usersOf(system, data), turnedOn && !isEnemy ? data.gameSystems?.[turnedOn.id] : fighting?.left()],
    undo() {
      // A second shop or enemy made meanwhile still needs it.
      if (usersOf(system, data).every((user) => users.includes(user))) undoSystem?.()
    },
  }
}

/** The key or the switch that is made along with a gate: the item or the flag the gate waits for. */
interface MadeOpener {
  readonly thingId: string
  readonly itemId?: string
  readonly flag?: string
  undo(): void
}

/** What a gate opens by where nothing was chosen; `null` for any other thing. */
function openerFor(
  { store, data, packs, translate }: Making,
  templateId: string,
  choices: NewThingChoices,
): MadeOpener | null {
  if (makesKey(templateId, choices)) {
    const key = makeKey(store, data, packs, translate)
    return key && { thingId: key.thing.id, itemId: key.item.id, undo: () => takeKeyBack(store, key) }
  }
  if (makesSwitch(templateId, choices)) {
    const lever = makeSwitch(store, data, packs, translate)
    return lever && { thingId: lever.thing.id, flag: lever.flag.id, undo: () => takeSwitchBack(store, lever) }
  }
  return null
}

/** Whether it is a gate that waits for a switch. It remembers nothing: it is open as long as the switch is on. */
function opensBySwitch(templateId: string, { switchFlag }: NewThingChoices): boolean {
  return templateId === LOCK_TEMPLATE_ID && switchFlag !== undefined
}

/** The flags a thing needs that are not in the game yet, and the `own` one of a switch, called after it. */
function flagsFor({ store, translate }: Making, template: OfferedTemplate, name: string, choices: NewThingChoices) {
  const wanted = opensBySwitch(template.id, choices) ? [] : (template.flags ?? [])
  const made: FlagData[] = wanted.filter((flag) => !store.flags().some((f) => f.id === flag.id))
  for (const flag of made) store.upsertFlag({ ...flag, name: translate(flag.name) })
  const own = template.id === SWITCH_TEMPLATE_ID ? newSwitchFlag(store, name, translate) : null
  if (own) made.push(own)
  return {
    own: own?.id,
    undo() {
      // One that a second chest made meanwhile uses stays: the store refuses.
      for (const flag of made) store.removeFlag(flag.id)
    },
  }
}

/** The item a thing to pick up gives, or the new one that lies in a chest; `null` where there is none. */
function itemGivenBy(
  { store, data }: Making,
  templateId: string,
  name: string,
  picture: ThingPicture | null,
  { itemId, strength = NEW_WEAPON_STRENGTH, newItem, newItemPicture = null }: NewThingChoices,
): MadeItem | null {
  if (templateId === ITEM_TEMPLATE_ID) return itemFor(store, data, { name, itemId, picture })
  if (templateId === WEAPON_TEMPLATE_ID) return itemFor(store, data, { name, itemId, picture, strength })
  if (templateId === CHEST_TEMPLATE_ID && newItem)
    return itemFor(store, data, { name: newItem, picture: newItemPicture })
  return null
}

/** `thing` with the item it is about: what lies in a chest, what opens a gate, or what one picks up. */
function withItsItem(
  thing: EntityDefinition,
  templateId: string,
  gives: MadeItem | null,
  opener: MadeOpener | null,
  choices: NewThingChoices,
): EntityDefinition {
  if (templateId === CHEST_TEMPLATE_ID || templateId === LOCK_TEMPLATE_ID) {
    const itemId = gives?.item.id || choices.itemId || opener?.itemId
    return itemId ? withItem(thing, itemId) : thing
  }
  return gives ? thatGives(thing, gives.item, choices.picture !== undefined) : thing
}

/** Remove a gate's key, unless something else made meanwhile needs it. */
function takeKeyBack(store: NewThingStore, { item, thing }: MadeKey): void {
  const now = store.data?.entityLibrary?.find((e) => e.id === thing.id)
  store.removeEntity(thing.id, 'objects')
  if (!store.removeItem(item.id).removed && now) store.upsertEntity(now, 'objects')
}

/** Remove a gate's switch, unless something else waits for it meanwhile. */
function takeSwitchBack(store: NewThingStore, { flag, thing }: MadeSwitch): void {
  const now = store.data?.entityLibrary?.find((e) => e.id === thing.id)
  store.removeEntity(thing.id, 'objects')
  if (!store.removeFlag(flag.id).removed && now) store.upsertEntity(now, 'objects')
}
