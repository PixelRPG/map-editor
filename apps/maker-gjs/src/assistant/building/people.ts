import { type EntityDefinition, type NpcBehavior, withNameText } from '@pixelrpg/engine'

import { withBehaviour } from '../../services/behaviour-choice.ts'
import { newFigure } from '../../services/new-figure.ts'
import { takenThingIds } from '../../services/placed-things.ts'
import { uniqueIdFrom } from '../../services/project-store-sprite-sets.ts'
import type { Asked } from '../asked.ts'
import { standingCell } from '../workbench.ts'
import { Faults, refuse } from './faults.ts'
import { namesLike } from './near-words.ts'
import { placeAsked, placesAsked, putThere } from './places.ts'
import { withTalk } from './talk.ts'
import { readWhen } from './when.ts'
import { placesWithOwn, putBack, whoIsMeant } from './whom.ts'
import type { ChangeKind, Work } from './work.ts'

const MOVES: Readonly<Record<string, NpcBehavior>> = { still: 'still', wander: 'wander', follow: 'follow' }

/** What can be said of somebody, new or not: each makes them another one. */
const TRAITS: Readonly<Record<string, (entity: EntityDefinition, asked: Asked, work: Work) => EntityDefinition>> = {
  looks: (entity, asked, { sheets }) => withLook(entity, asked, sheets),
  moves: (entity, asked) => withBehaviour(entity, MOVES[asked.oneOf('moves', Object.keys(MOVES)) ?? 'still']),
  talk: (entity, asked, { names }) => withTalk(entity, asked.value('talk'), asked.nameOf('talk'), names),
  only_while: (entity, asked, { names }) => {
    const value = asked.value('only_while')
    const others = entity.components.filter(({ type }) => type !== 'presence')
    if (value === 'always') return { ...entity, components: others }
    const when = readWhen(value, asked.nameOf('only_while'), names)
    return { ...entity, components: [...others, { type: 'presence', when }] }
  },
}

const ABOUT = {
  looks: 'the sheet of a figure, "people-merchant"; look_at_pictures shows them',
  moves: 'still, wander or follow; still without it',
  talk: 'what is said: words, or rows, see "talk"',
  only_while: 'there only while this is so, see "when"; "always" takes that away',
}

function withTraits(entity: EntityDefinition, asked: Asked, work: Work): EntityDefinition {
  const faults = new Faults()
  const done = Object.keys(TRAITS)
    .filter((key) => asked.has(key))
    .reduce((now, key) => faults.try(() => TRAITS[key](now, asked, work)) ?? now, entity)
  faults.end()
  return done
}

/** Somebody new. */
export const person: ChangeKind = {
  fields: { ...ABOUT, at: 'where they stand, ["map", column, row], or a list of such places' },
  example: {
    person: 'Miller',
    looks: 'people-merchant',
    at: ['village', 14, 16],
    talk: [
      { when: 'the wheel turns', say: 'Listen how it hums!' },
      { when: { has: 'Flour' }, say: 'You have flour? Then the wheel turns again!', set: 'the wheel turns' },
      { say: 'My wheel stands still.' },
    ],
  },
  begin(asked, work) {
    const { names } = work
    const { draft } = names
    const text = draft.words(asked.value('person'), asked.nameOf('person'))
    const { name } = withNameText({ name: '' }, text, draft.languages)
    if (names.find('person', name)) {
      return refuse(
        asked.nameOf('person'),
        `there is a person "${name}" already. {"change": "${name}", …} changes them`,
      )
    }
    const id = uniqueIdFrom(name, takenThingIds(draft.data, draft.maps), 'person', draft.mark)
    const figure = newFigure('person', id, name, { spriteSetId: '', ids: [0] })
    draft.data.entityLibrary = [...(draft.data.entityLibrary ?? []), withNameText(figure, text, draft.languages)]
    return () => {
      const faults = new Faults()
      const entity = draft.data.entityLibrary?.find((one) => one.id === id) as EntityDefinition
      faults.try(() => putBack({ entity }, withTraits(entity, asked, work), names))
      const places = asked.has('at') ? faults.try(() => placesAsked(asked.value('at'), asked.nameOf('at'), names)) : []
      for (const place of places ?? []) faults.try(() => putThere(id, place, asked.nameOf('at'), work))
      faults.end()
    }
  },
}

/** Somebody or something there is, changed. */
export const change: ChangeKind = {
  fields: {
    ...ABOUT,
    name: 'a new name',
    at: 'only the one that stands there, ["map", column, row]; without it everywhere',
    talk: 'all of the talk anew, or only some rows by their number: {"1": {…}, "before 0": {…}, "3": null}',
  },
  example: { change: 'Baker', talk: { 'before 0': { when: { with: 'Beetle' }, say: 'What a big beetle!' } } },
  begin(asked, { names, ...work }) {
    const { draft } = names
    const name = asked.neededText('change')
    return () => {
      const place = asked.has('at') ? placeAsked(asked.value('at'), asked.nameOf('at'), names) : null
      const meant = whoIsMeant(name, place, asked.nameOf(place ? 'at' : 'change'), names)
      const called = asked.has('name') ? draft.words(asked.value('name'), asked.nameOf('name')) : undefined
      const named = called === undefined ? meant.entity : withNameText(meant.entity, called, draft.languages)
      const edited = withTraits(named, asked, { names, ...work })
      if (edited === meant.entity) refuse(asked.nameOf('change'), 'says nothing to change')
      putBack(meant, edited, names)
      const own = asked.has('talk') && !meant.there ? placesWithOwn(meant.entity.id, 'actions', draft.maps) : []
      if (own.length > 0)
        draft.notes.push(`${name} still says something else at ${own.join(' · ')}: change it there with "at".`)
    }
  },
}

function withLook(entity: EntityDefinition, asked: Asked, sheets: Work['sheets']): EntityDefinition {
  const id = asked.neededText('looks')
  const figures = [...sheets].flatMap(([sheet, { data }]) =>
    data?.kind === 'character' ? [[sheet, data] as const] : [],
  )
  const [, data] = figures.find(([sheet]) => sheet === id) ?? []
  if (!data) {
    const known = figures.map(([sheet]) => sheet)
    return refuse(asked.nameOf('looks'), `the game has no figure "${id}". Figures: ${namesLike(id, known)}`)
  }
  const visual = { type: 'visual', spriteSetId: id, spriteId: standingCell(data, 'down'), animationId: 'idle-down' }
  const isVisual = ({ type }: { type: string }) => type === 'visual'
  const components = entity.components.some(isVisual)
    ? entity.components.map((one) => (isVisual(one) ? { ...one, ...visual } : one))
    : [visual, ...entity.components]
  return { ...entity, components }
}
