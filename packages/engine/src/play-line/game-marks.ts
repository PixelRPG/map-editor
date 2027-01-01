import { listIn, nameIn, rawOf } from './read.ts'

/** What a device has to have for a scene, or has of it, each part by its mark (`marks.ts`): the game as the run plays it, maps and sheets by their id. */
export interface GameMarks {
  readonly game: string
  readonly maps: Readonly<Record<string, string>>
  readonly sheets: Readonly<Record<string, string>>
}

/** The parts a device has not, or not as the leader has them. */
export interface Lacks {
  readonly game: boolean
  readonly maps: readonly string[]
  readonly sheets: readonly string[]
}

/** More sheets on a map, or changed in a run, are in no game. */
const MOST = 1000

const othersIn = (needed: Readonly<Record<string, string>>, own: Readonly<Record<string, string>>): string[] =>
  Object.keys(needed).filter((id) => needed[id] !== own[id])

/** What is missing of `needed`; `null` = nothing. */
export function lacksOf(needed: GameMarks, own: GameMarks): Lacks | null {
  const lacks = {
    game: needed.game !== own.game,
    maps: othersIn(needed.maps, own.maps),
    sheets: othersIn(needed.sheets, own.sheets),
  }
  return lacks.game || lacks.maps.length > 0 || lacks.sheets.length > 0 ? lacks : null
}

/** Each part of `lacks` with the mark it has in `marks`, to compare what was lacking now and the last time. */
export function markedParts(lacks: Lacks, { game, maps, sheets }: GameMarks): string[] {
  return [
    ...(lacks.game ? [`game ${game}`] : []),
    ...lacks.maps.map((id) => `map ${id} ${maps[id]}`),
    ...lacks.sheets.map((id) => `sheet ${id} ${sheets[id]}`),
  ]
}

export function gameMarksIn(value: unknown): GameMarks | null {
  const raw = rawOf(value)
  const [game, maps, sheets] = [nameIn(raw?.game), marksById(raw?.maps), marksById(raw?.sheets)]
  return game === null || !maps || !sheets ? null : { game, maps, sheets }
}

function marksById(value: unknown): Record<string, string> | null {
  const entries = listIn(
    Object.entries(rawOf(value) ?? {}),
    (entry) => {
      const [id, mark] = entry as [unknown, unknown]
      const named = [nameIn(id), nameIn(mark)] as const
      return named.includes(null) ? null : (named as readonly [string, string])
    },
    MOST,
  )
  return rawOf(value) && entries && Object.fromEntries(entries)
}

/** What a guest says they lack, each once, and nothing that was not needed: else they could ask for anything. */
export function lacksIn(value: unknown, needed: GameMarks): Lacks | null {
  const raw = rawOf(value)
  const [maps, sheets] = [listIn(raw?.maps, nameIn, MOST), listIn(raw?.sheets, nameIn, MOST)]
  if (!raw || !maps || !sheets) return null
  return {
    game: raw.game === true,
    maps: Object.keys(needed.maps).filter((id) => maps.includes(id)),
    sheets: Object.keys(needed.sheets).filter((id) => sheets.includes(id)),
  }
}
