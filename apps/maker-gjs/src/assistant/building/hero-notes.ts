import {
  type EntityDefinition,
  findAnswerUsages,
  findPersonUsages,
  type GameProjectData,
  getComponentData,
  heroOfPlayer,
  nameText,
  textLanguages,
  textPlaces,
  wornSheetOf,
} from '@pixelrpg/engine'

import { placesOf } from '../../services/placed-things.ts'
import { type GameFacts, ownersTold } from '../game-facts.ts'
import { inWords } from './names.ts'
import { heroesBetween } from './who-plays.ts'

/** What still means the one who was played before, or somebody one can meet, a sentence for each. */
export function newHeroNotes(before: GameFacts, after: GameFacts): string[] {
  const figure = (data: GameProjectData, id: string | null) => data.entityLibrary?.find((one) => one.id === id)
  const told = ownersTold(after)
  return heroesBetween(before.data, after.data).flatMap(({ player, after: id }) => {
    const [was, is] = [figure(before.data, heroOfPlayer(before.data, player)), figure(after.data, id)]
    if (!is) return []
    const { name } = is
    const places = placesOf(is.id, after.maps).map(
      ({ mapId, placement: { tileX, tileY } }) => `${mapId} ${tileX},${tileY}`,
    )
    const asking = [
      ...findPersonUsages(after.data, after.maps).filter(({ entityId }) => entityId === is.id),
      ...findAnswerUsages(after.data, after.maps).filter(
        ({ leaf: { askedBy } }) => askedBy.kind === 'thing' && askedBy.id === is.id,
      ),
    ]
    const naming = player === 1 && was ? saying(was, is, after) : []
    const undrawn = notDrawnOn(is, after.data)
    return [
      ...(places.length > 0
        ? [
            `${name} also stands at ${places.join(' · ')}, so one meets ${name} there. "remove" with "at" takes that away.`,
          ]
        : []),
      ...(asking.length > 0 ? [`${told(asking)} waits for something with ${name}, whom one plays now.`] : []),
      ...(naming.length > 0 ? [`"${was?.name}" is still named by ${told(naming)}. Is that the hero?`] : []),
      ...(undrawn.length > 0 ? [`Not to be seen on ${name}, who can wear it: ${undrawn.join(', ')}.`] : []),
    ]
  })
}

/** Where a text has the name of `was`, in any language, unless `is` has the same. */
function saying(was: EntityDefinition, is: EntityDefinition, { data, maps }: GameFacts) {
  const languages = textLanguages(data)
  const now = inWords(nameText(is, languages))
  const old = inWords(nameText(was, languages)).filter((name) => name.trim() !== '' && !now.includes(name))
  const words = old.map(
    (name) => new RegExp(`(?<!\\p{L})${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?!\\p{L})`, 'u'),
  )
  return textPlaces(data, maps)
    .filter(({ text, isName }) => !isName && inWords(text).some((one) => words.some((word) => word.test(one))))
    .map(({ owner, placement }) => ({ owner, mapId: null, placementId: null, ...placement }))
}

/** The clothes that are drawn for others and not for how `figure` looks. */
function notDrawnOn(figure: EntityDefinition, { items = [] }: GameProjectData): string[] {
  const look = getComponentData(figure, 'visual')?.spriteSetId
  if (typeof look !== 'string') return []
  return items.flatMap((item) => (item.look?.sheets?.length && !wornSheetOf(item, look) ? [item.id] : []))
}
