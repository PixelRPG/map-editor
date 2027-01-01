import { type BuildingStamp, buildingStamp, type PlannedBuilding } from '@pixelrpg/engine'

import { refuse } from './faults.ts'

/** A building one can paint, and what its parts can look like. */
export interface ColouredBuilding {
  readonly name: string
  readonly stamp: BuildingStamp
  readonly parts: PlannedBuilding['parts']
}

type Part = PlannedBuilding['parts'][number]

/** Words between a colour and its part that say nothing of their own. */
const FILLERS: ReadonlySet<string> = new Set(['a', 'an', 'the', 'its', 'in', 'of', 'has', 'colour', 'color', 'colored'])

const wordsOf = (text: string): string[] => {
  const words: string[] = text.toLowerCase().match(/[\p{L}\p{N}_]+/gu) ?? []
  return words.map((word) => (word === 'gray' ? 'grey' : word))
}

/** `walls` and `Wall` are one word. */
const bare = (word: string) => word.replace(/s$/, '')

/**
 * The one of `buildings` that `text` names with colours: "House, blue roof, grey walls", "House with a
 * brown roof". `undefined` where none is meant; a colour it does not have is refused with those it has.
 */
export function inColours<T extends ColouredBuilding>(
  buildings: readonly T[],
  text: string,
  at: string,
): T | undefined {
  const [all, longestFirst] = [wordsOf(text), buildings.toSorted((a, b) => b.name.length - a.name.length)]
  for (const building of longestFirst) {
    const own = wordsOf(building.name)
    const begin = all.findIndex((_, i) => own.every((word, n) => all[i + n] === word))
    if (own.length === 0 || begin < 0) continue
    const rest = withoutName(text, own)
    const isOfIt = wordsOf(rest).some((word) =>
      building.parts.some((part) => isPart(part, word) || hasColour(part, word)),
    )
    // "House plant" is no house.
    if (!isOfIt) continue
    return { ...building, stamp: recoloured(building, rest, at) }
  }
  return undefined
}

const withoutName = (text: string, name: readonly string[]) =>
  text.replace(new RegExp(name.join('[^\\p{L}\\p{N}]+'), 'iu'), ',')

const isPart = ({ id, name }: Part, word: string) => [id, name].some((one) => bare(one.toLowerCase()) === bare(word))
const hasColour = ({ colours }: Part, word: string) => colours.some(({ name }) => wordsOf(name).includes(word))

function recoloured({ name, stamp, parts }: ColouredBuilding, rest: string, at: string): BuildingStamp {
  const chosen = new Map<Part, number>()
  for (const phrase of withWholeNames(rest, parts).split(/[,;+&]|\band\b|\bwith\b/i)) {
    for (const { part, colour } of pairsIn(wordsOf(phrase), parts)) {
      // One part needs no name: "Market stall, green".
      const meant = part ?? (parts.length === 1 ? parts[0] : undefined)
      const index = meant && colour.length > 0 ? colourCalled(meant, colour) : -1
      if (!meant || index < 0) return refuse(at, whyNot(name, parts, colour, meant))
      chosen.set(meant, index)
    }
  }
  return buildingStamp({ ...stamp.building, colours: parts.map((part) => chosen.get(part) ?? 0) })
}

/** "brown with grass" is one colour where a part has one of that name, so it is not cut at its "with". */
const withWholeNames = (text: string, parts: readonly Part[]) =>
  parts
    .flatMap(({ colours }) => colours.map(({ name }) => name.toLowerCase()))
    .filter((name) => name.includes(' '))
    .toSorted((a, b) => b.length - a.length)
    .reduce((now, name) => now.replaceAll(name, name.replaceAll(' ', '_')), text.toLowerCase())

interface Pair {
  readonly part?: Part
  readonly colour: readonly string[]
}

/** "grey wall blue roof" are two; in "roof blue" the part comes first. */
function pairsIn(words: readonly string[], parts: readonly Part[]): Pair[] {
  const pairs: Pair[] = []
  let colour: string[] = []
  for (const word of words.filter((one) => !FILLERS.has(one))) {
    const part = parts.find((one) => isPart(one, word))
    if (!part) colour.push(word)
    else {
      pairs.push({ part, colour })
      colour = []
    }
  }
  if (colour.length === 0) return pairs
  const last = pairs.at(-1)
  return last?.colour.length === 0 ? [...pairs.slice(0, -1), { ...last, colour }] : [...pairs, { colour }]
}

/** A colour by its whole name, or by a word only one of them has: "blue" is the light blue one. */
function colourCalled({ colours }: Part, said: readonly string[]): number {
  const words = said.flatMap((word) => word.split('_'))
  const whole = colours.findIndex(({ name }) => wordsOf(name).join(' ') === words.join(' '))
  if (whole >= 0) return whole
  const like = colours.flatMap(({ name }, i) => (words.every((word) => wordsOf(name).includes(word)) ? [i] : []))
  return like.length === 1 ? like[0] : -1
}

function whyNot(name: string, parts: readonly Part[], colour: readonly string[], part?: Part): string {
  const meant = part ?? parts[0]
  const example = `"${name}, ${(meant.colours.at(-1)?.name ?? '').toLowerCase()} ${meant.name.toLowerCase()}"`
  const said = colour.join(' ').replaceAll('_', ' ')
  const begin = !part
    ? `say what of ${name} is ${said}`
    : said
      ? `${name} has no ${said} ${part.name.toLowerCase()}`
      : `say which colour the ${part.name.toLowerCase()} of ${name} gets`
  return `${begin}, as ${example}. It has ${colourWords(parts)}`
}

/** `roof in orange, sand or brown; wall in grey or sand`. */
export const colourWords = (parts: PlannedBuilding['parts']): string =>
  parts
    .filter(({ colours }) => colours.length > 1)
    .map(({ name, colours }) => {
      const names = colours.map((one) => one.name.toLowerCase())
      return `${name.toLowerCase()} in ${names.slice(0, -1).join(', ')} or ${names.at(-1)}`
    })
    .join('; ')
