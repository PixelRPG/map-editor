import { type EntityDefinition, type NpcBehavior, withNameText } from '@pixelrpg/engine'

import { withBehaviour, withChoice } from '../../services/behaviour-choice.ts'
import { newFigure } from '../../services/new-figure.ts'
import { FIGHTING_TRAITS, isEnemy } from './fighting.ts'
import { somebodyNew } from './newcomer.ts'
import { aboutOf, blocks, looks, onlyWhile, talk, type Traits, withTraits } from './traits.ts'
import { LOOT_TRAITS } from './loot.ts'
import { round, withoutStops } from './rounds.ts'
import { A_NEW_NAME, type ChangeKind } from './work.ts'

const MOVES: Readonly<Record<string, NpcBehavior>> = { still: 'still', wander: 'wander', follow: 'follow' }

export const PERSON: Traits<EntityDefinition> = {
  looks: { about: 'the sheet of a figure, "people-merchant"; look_at_pictures shows them', make: looks },
  enemy: FIGHTING_TRAITS.enemy,
  moves: {
    about: 'still, wander or follow; still without it, and an enemy follows',
    make(entity, asked) {
      const moves = asked.oneOf('moves', Object.keys(MOVES)) ?? 'still'
      const standing = withoutStops(entity)
      if (!isEnemy(entity)) return withBehaviour(standing, MOVES[moves])
      if (moves === 'wander') asked.refuse('moves', 'of an enemy is still or follow, or it walks a "round"')
      return withChoice(standing, moves === 'still' ? 'stationary' : 'chase')
    },
  },
  round,
  talk: {
    about: 'what is said: words, or rows, see "talk"',
    make(entity, asked, work) {
      if (isEnemy(entity))
        asked.refuse('talk', 'is for whoever is no enemy. "defeated" is what comes when it is beaten')
      return talk(entity, asked, work)
    },
  },
  defeated: FIGHTING_TRAITS.defeated,
  ...LOOT_TRAITS,
  hearts: FIGHTING_TRAITS.hearts,
  fights: FIGHTING_TRAITS.fights,
  blocks,
  only_while: onlyWhile,
}

/** What a change for the whole game changes as well for whoever walks a round of their own. */
export const EVERYWHERE: Traits<EntityDefinition> = { enemy: PERSON.enemy, moves: PERSON.moves, ...LOOT_TRAITS }

/** Somebody new. */
export const person: ChangeKind = {
  itself: A_NEW_NAME,
  fields: { ...aboutOf(PERSON), at: 'where they stand, ["map", column, row], or a list of such places' },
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
  begin: (asked, work) =>
    somebodyNew('person', asked, work, {
      begun: (id, text, { languages }) => {
        const { name } = withNameText({ name: '' }, text, languages)
        return withNameText(newFigure('person', id, name, { spriteSetId: '', ids: [0] }), text, languages)
      },
      made: (entity) => withTraits(entity, PERSON, asked, work),
    }),
}
