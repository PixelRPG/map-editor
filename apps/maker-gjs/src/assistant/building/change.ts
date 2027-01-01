import { type EntityDefinition, isPerson, resolvePlacementDefinition, withNameText } from '@pixelrpg/engine'

import type { Asked } from '../asked.ts'
import { refuse } from './faults.ts'
import { ITEM } from './items.ts'
import { EVERYWHERE, PERSON } from './people.ts'
import { changeWhole, MAP_FIELDS } from './map-edits.ts'
import { placeAsked } from './places.ts'
import { TASK } from './tasks.ts'
import { THING } from './things.ts'
import { type Traits, withTraits } from './traits.ts'
import { kindMeant, type Meanable } from './which.ts'
import { GAME_FIELDS } from './who-plays.ts'
import { putBack, standingWithOwn, whereIs, whoIsMeant } from './whom.ts'
import type { ChangeKind, Work } from './work.ts'

const OWN = {
  name: 'a new name, also {"en": "…", "de": "…"}',
  at: 'only the one that stands there, ["map", column, row]; without it everywhere',
  talk: 'all of the talk anew, or only some rows by their number: {"1": {…}, "before 0": {…}, "3": null}',
  ...MAP_FIELDS,
  ...GAME_FIELDS,
  kind: 'person, thing, item, task, map or game, where two share the name',
}
const ALWAYS = ['change', 'name', 'at', 'kind']
const MEANT: readonly Meanable[] = ['somebody', 'item', 'task', 'map', 'game']

const FIELDS: Readonly<Partial<Record<Meanable, readonly string[]>>> = {
  somebody: [...Object.keys(PERSON), ...Object.keys(THING)],
  item: Object.keys(ITEM),
  task: Object.keys(TASK),
  map: Object.keys(MAP_FIELDS),
  game: Object.keys(GAME_FIELDS),
}

/** Somebody or something there is, changed; or a map, or the game itself. */
export const change: ChangeKind = {
  fields: OWN,
  takes: ['person', 'thing', 'item', 'task'],
  about: [
    '{"change": "game", …} is the game itself: "name", "players", "heroes". A map takes "name", "size", "music" and "mood".',
    'Whoever one plays walks and fights as the hero before, unless they have a speed, hearts or a weapon of their own.',
  ],
  example: { change: 'Baker', talk: { 'before 0': { when: { with: 'Beetle' }, say: 'What a big beetle!' } } },
  begin(asked, work) {
    const { draft } = work.names
    const name = asked.neededText('change')
    const fits = (kind: Meanable) => asked.written().every((key) => ALWAYS.includes(key) || FIELDS[kind]?.includes(key))
    const meant = () => kindMeant(asked, 'change', work.names, { kinds: MEANT, fits })
    if (work.names.isCalled('map', name) || work.names.isCalled('game', name)) {
      const kind = meant()
      if (kind === 'map' || kind === 'game') {
        return changeWhole(kind, name, asked, work)
      }
    }
    return () => {
      const kind = meant()
      // The room behind a door of the same call is there only now.
      if (kind === 'map' || kind === 'game') return changeWhole(kind, name, asked, work)()
      if (kind === 'somebody') return changeSomebody(name, asked, work)
      if (asked.has('at')) asked.refuse('at', `is for people and things; "${name}" is an ${kind}`)
      const id = work.names.get(kind === 'item' ? 'item' : 'task', name, asked.nameOf('change'))
      const called = asked.has('name') ? draft.words(asked.value('name'), asked.nameOf('name')) : undefined
      const { data } = draft
      if (kind === 'item') {
        const made = <T extends { id: string }>(one: T, traits: Traits<T>, rest: Partial<T>) =>
          one.id === id ? changed({ ...one, ...rest }, one, traits, kind, asked, work) : one
        data.items = data.items?.map((one) => made(one, ITEM, called === undefined ? {} : { name: called }))
        return
      }
      data.tasks = data.tasks?.map((one) => {
        if (one.id !== id) return one
        return changed(called === undefined ? one : { ...one, title: called }, one, TASK, kind, asked, work)
      })
    }
  },
}

/** `named`, which is `was` with its new name if it got one, with all else that was asked for. */
function changed<T>(named: T, was: T, traits: Traits<T>, kind: string, asked: Asked, work: Work): T {
  const strange = asked.written().find((key) => !ALWAYS.includes(key) && !(key in traits))
  if (strange) {
    refuse(asked.nameOf(strange), `no ${kind} has that. A ${kind} takes: name, ${Object.keys(traits).join(', ')}`)
  }
  const edited = withTraits(named, traits, asked, work)
  return edited === was ? refuse(asked.nameOf('change'), 'says nothing to change') : edited
}

function changeSomebody(name: string, asked: Asked, work: Work): void {
  const { names } = work
  const { draft } = names
  const place = asked.has('at') ? placeAsked(asked.value('at'), asked.nameOf('at'), names) : null
  const meant = whoIsMeant(name, place, asked.nameOf(place ? 'at' : 'change'), names)
  const [kind, traits] = isPerson(meant.entity) ? (['person', PERSON] as const) : (['thing', THING] as const)
  const called = asked.has('name') ? draft.words(asked.value('name'), asked.nameOf('name')) : undefined
  const named: EntityDefinition =
    called === undefined ? meant.entity : withNameText(meant.entity, called, draft.languages)
  putBack(meant, changed(named, meant.entity, traits, kind, asked, work), names)
  if (meant.there) return
  for (const there of standingWithOwn(meant.entity.id, ['hostile', 'npc-route'], draft.maps)) {
    const entity = resolvePlacementDefinition(there.placement, draft.data.entityLibrary ?? [])
    if (entity && kind === 'person') putBack({ entity, there }, withTraits(entity, EVERYWHERE, asked, work), names)
  }
  const isTalk = asked.has('talk') || asked.has('defeated')
  const own = isTalk ? standingWithOwn(meant.entity.id, ['actions'], draft.maps).map(whereIs) : []
  if (own.length > 0) {
    draft.notes.push(`${name} still says something else at ${own.join(' · ')}: change it there with "at".`)
  }
}
