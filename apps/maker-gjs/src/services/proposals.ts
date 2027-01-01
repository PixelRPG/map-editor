import Gio from '@girs/gio-2.0'
import GLib from '@girs/glib-2.0'
import {
  type Area,
  leftToTake,
  type packedChange,
  type Picture,
  type PixelChange,
  ProposalState,
  type Size,
  unpackedChange,
  withChange,
} from '@pixelrpg/drawing'

import { fileExists, namesIn, readBinaryFile, writeJsonFile } from './file-io.ts'
import { KeptGames } from './kept-games.ts'
import { type PicturePlace, type PiecePlace, tilesOf } from './picture-edits.ts'

type Packed = ReturnType<typeof packedChange>

/** One picture of the game, and what the assistant would make of it. */
export interface ProposedPicture {
  readonly place: PicturePlace | PiecePlace
  /** The pixels that are to be others than they were. */
  readonly change: Packed
  /** All of it, to tell whether it was taken as it is. */
  readonly whole: Packed
}

/** What an item looks like on everybody who has this look. */
export interface ClothesOnFigure {
  readonly item: string
  /** The sheet of the figure. */
  readonly figure: string
}

/** What the assistant proposes for a picture, for a whole figure or for clothes, as its file has it. */
export interface Proposal extends ProposedPicture {
  /** The picture as an answer names it, "garden#188", or the figure, "people-child". */
  readonly called: string
  /**
   * Set for clothes. They may not be drawn yet, and somebody may choose others for the item, so their pictures
   * are not places of a sheet but {@link sideOfClothes}; `clothesNow` knows what is there.
   */
  readonly clothes?: ClothesOnFigure
  /** The other pictures of a figure, all of its sheet, or of clothes; not there for a thing. */
  readonly more?: readonly ProposedPicture[]
  /** One line for the person. */
  readonly why: string
  readonly width: number
  readonly height: number
  /** When it was made: a name may come again after somebody took a proposal back. */
  readonly at: number
}

/** What the person would like to be different. */
export interface Wish {
  readonly words: string
  /** The part they had marked. */
  readonly part: Area | null
  /** Which picture of a figure they had before them. */
  readonly spriteId?: number
}

export interface ProposalAnswer {
  readonly state: ProposalState
  readonly wish?: Wish
  /** The copy it was said to, where somebody draws on one for a single place; not there when it is about the picture itself. */
  readonly place?: PicturePlace | PiecePlace
}

/** The folder with the proposals for this game, beside what else is kept of it. */
export const proposalFolder = (kept: string): string => GLib.build_filenamev([kept, 'proposals'])

/** The file of the answer. The assistant writes the proposal and the app the answer, so no file has two writers. */
export const answerFile = (folder: string, name: string): string =>
  GLib.build_filenamev([folder, `${name}.answer.json`])

/** The place of one of the `CLOTHES_SIDES` in a proposal for clothes. No sheet has this id, so an older app passes it over. */
export const sideOfClothes = (side: number): PicturePlace => ({ spriteSetId: '', spriteId: side })

const isSameClothes = (one: ClothesOnFigure | undefined, other: ClothesOnFigure | undefined): boolean =>
  one?.item === other?.item && one?.figure === other?.figure

export function changeOf(packed: Packed, { width, height }: Size): PixelChange | null {
  return unpackedChange(packed, { left: 0, top: 0, width, height })
}

export function isSamePlace(one: PicturePlace | PiecePlace, other: PicturePlace | PiecePlace): boolean {
  const [tiles, others] = [tilesOf(one), tilesOf(other)]
  return (
    one.spriteSetId === other.spriteSetId &&
    tiles.length === others.length &&
    tiles.every((id, i) => id === others[i]) &&
    ('columns' in one ? one.columns : 1) === ('columns' in other ? other.columns : 1)
  )
}

export const picturesOf = (proposal: Proposal): readonly ProposedPicture[] => [proposal, ...(proposal.more ?? [])]

/** Whether both are for the same picture, or for the same figure. */
export function isForSame(one: Proposal, other: Proposal): boolean {
  if (one.clothes || other.clothes) return isSameClothes(one.clothes, other.clothes)
  if (one.more && other.more) return one.place.spriteSetId === other.place.spriteSetId
  return !one.more && !other.more && isSamePlace(one.place, other.place)
}

/** The same proposal for a copy of its picture, or of its whole sheet: that has the same pictures under the same numbers. */
export function forCopy(proposal: Proposal, copy: PicturePlace | PiecePlace | undefined): Proposal {
  // Clothes are found by who wears them.
  if (!copy || proposal.clothes) return proposal
  const { more } = proposal
  const there = <T extends ProposedPicture>(one: T): T => ({
    ...one,
    place: more ? { ...one.place, spriteSetId: copy.spriteSetId } : copy,
  })
  return { ...there(proposal), ...(more ? { more: more.map(there) } : {}) }
}

export function readAnswer(folder: string, name: string): ProposalAnswer {
  const read = readJson<ProposalAnswer>(answerFile(folder, name))
  return read && Object.values(ProposalState).includes(read.state) ? read : { state: ProposalState.Open }
}

/** A proposal for the picture or the figure somebody draws on. */
export interface ProposalThere {
  readonly name: string
  readonly at: number
  readonly why: string
  /** By the number of the picture, of one over several tiles by that of the first. */
  readonly changes: ReadonlyMap<number, PixelChange>
  readonly answer: ProposalAnswer
  /** Where somebody draws, if that is a copy: what they say goes for that one alone. */
  readonly copy?: PicturePlace | PiecePlace
}

/** Where somebody draws, and the picture that one was copied from a moment ago. */
export interface DrawnPlace {
  readonly place: PicturePlace | PiecePlace
  readonly copyOf?: PicturePlace | PiecePlace
}

/** A proposal nobody has said anything to. */
export interface WaitingProposal {
  readonly at: number
  readonly why: string
  /** What it would look like, of a figure the first picture that changes. */
  readonly picture: Picture
  readonly place: PicturePlace | PiecePlace
  readonly isForFigure: boolean
  readonly clothes?: ClothesOnFigure
}

/** Reads a picture of a proposal as it is now; `null` when there is none to draw on. */
export type ReadProposed = (place: PicturePlace | PiecePlace, clothes?: ClothesOnFigure) => Picture | null

/** Which ones the person knows of, by when they were made. Written by the app alone, as the answers are. */
const TOLD = 'told.json'

/** The proposals for one game, for whoever is asked. */
export class Proposals {
  constructor(
    private readonly projectPath: string,
    private readonly kept = new KeptGames(),
  ) {}

  /** The one for this picture, as large as it is now; `null` without one. */
  for(drawn: DrawnPlace, size: Size): ProposalThere | null {
    return this.latest(drawn, size, (proposal, place) => !proposal.more && isSamePlace(proposal.place, place))
  }

  /** The one for the figure on this sheet, whose pictures are so large now. */
  forFigure(spriteSetId: string, size: Size, copyOf?: string): ProposalThere | null {
    const whole = (id: string) => ({ spriteSetId: id, spriteId: 0 })
    const drawn = { place: whole(spriteSetId), ...(copyOf ? { copyOf: whole(copyOf) } : {}) }
    return this.latest(drawn, size, ({ more, place }, { spriteSetId: id }) => !!more && place.spriteSetId === id)
  }

  /** The one for what an item looks like on a figure, whose pictures are so large. */
  forClothes(clothes: ClothesOnFigure, size: Size): ProposalThere | null {
    return this.latest({ place: sideOfClothes(0) }, size, (proposal) => isSameClothes(proposal.clothes, clothes))
  }

  /** Those nobody has answered, the latest first. `read` gives a picture as it is now: one that looks like that already is no proposal any more. */
  waiting(read: ReadProposed): WaitingProposal[] {
    return this.all().flatMap(({ proposal, answer }) => {
      if (answer.state !== ProposalState.Open || answer.wish) return []
      const { at, why, more, clothes } = proposal
      for (const { place, change: packed } of picturesOf(proposal)) {
        const [now, change] = [read(place, clothes), changeOf(packed, proposal)]
        const fits = now?.width === proposal.width && now.height === proposal.height
        if (!fits || !change || leftToTake(change, now).cells.length === 0) continue
        const isForFigure = !!more && !clothes
        // Of clothes the side that is seen, for the figure that belongs below it.
        const shown = clothes ? place : proposal.place
        const picture = withChange(now, change)
        return [{ at, why: String(why), place: shown, picture, isForFigure, ...(clothes ? { clothes } : {}) }]
      }
      return []
    })
  }

  /** When those were made that the person has seen or was told of. */
  get told(): readonly number[] {
    const folder = this.find()
    const told = folder && readJson<{ told?: unknown }>(GLib.build_filenamev([folder, TOLD]))?.told
    return Array.isArray(told) ? told : []
  }

  /** The person has seen those that were made then, or was told of them. */
  tell(...made: readonly number[]): void {
    const [folder, told] = [this.find(), this.told]
    if (!folder || made.every((at) => told.includes(at))) return
    // Nobody asks for those that are gone.
    const there = this.all().map(({ proposal }) => proposal.at)
    const all = there.filter((at) => told.includes(at) || made.includes(at))
    writeJsonFile(GLib.build_filenamev([folder, TOLD]), { told: all })
  }

  answer(name: string, answer: ProposalAnswer): void {
    const folder = this.find()
    // It may have been taken back meanwhile, and then nobody asks for the answer.
    if (folder && fileExists(GLib.build_filenamev([folder, `${name}.json`]))) {
      writeJsonFile(answerFile(folder, name), answer)
    }
  }

  /** Tells whenever a proposal came or went, until the answer is called. */
  follow(changed: () => void): () => void {
    let stop = () => {}
    const begin = () => {
      stop()
      const kept = this.kept.claim(this.projectPath)
      stop = kept ? this.watch(kept, begin, changed) : () => {}
    }
    begin()
    return () => stop()
  }

  /** The first one makes the folder, and GLib looks only every few seconds for one that is not there yet. */
  private watch(kept: string, begin: () => void, changed: () => void): () => void {
    const folder = proposalFolder(kept)
    const inside = fileExists(folder) ? monitored(folder, changed) : () => {}
    const beside = monitored(kept, (path) => {
      // As long as nothing is kept of a game its place is cleared away now and then, see `KeptGames.tidy`.
      if (path === kept ? fileExists(kept) : path !== folder) return
      begin()
      changed()
    })
    return () => {
      beside()
      inside()
    }
  }

  private latest(
    { place: here, copyOf }: DrawnPlace,
    { width, height }: Size,
    isFor: (proposal: Proposal, place: PicturePlace | PiecePlace) => boolean,
  ): ProposalThere | null {
    for (const { name, proposal, answer: said } of this.all()) {
      if (proposal.width !== width || proposal.height !== height) continue
      const isSaidHere = !!said.place && isFor(forCopy(proposal, said.place), here)
      const isItself = isFor(proposal, here)
      if (!isSaidHere && !isItself && !(copyOf && isFor(proposal, copyOf))) continue
      // What was said to a copy says nothing about the picture itself, nor about the next copy.
      const answer = said.place && !isSaidHere ? { state: ProposalState.Open } : said
      const changes = new Map<number, PixelChange>()
      for (const { place, change: packed } of picturesOf(proposal)) {
        const change = changeOf(packed, proposal)
        if (change) changes.set(tilesOf(proposal.more ? place : here)[0], change)
      }
      const there = { name, at: proposal.at, why: String(proposal.why), changes, answer }
      if (changes.size > 0) return isItself ? there : { ...there, copy: here }
    }
    return null
  }

  private all(): { name: string; proposal: Proposal; answer: ProposalAnswer }[] {
    const folder = this.find()
    if (!folder) return []
    return this.names(folder).flatMap((name) => {
      const proposal = readJson<Proposal>(GLib.build_filenamev([folder, `${name}.json`]))
      return proposal?.place ? [{ name, proposal, answer: readAnswer(folder, name) }] : []
    })
  }

  /** The latest first. */
  private names(folder: string): string[] {
    const numbers = namesIn(folder).flatMap((file) => /^p([1-9]\d*)\.json$/.exec(file)?.[1] ?? [])
    return numbers.sort((a, b) => Number(b) - Number(a)).map((number) => `p${number}`)
  }

  private find(): string | null {
    const kept = this.kept.find(this.projectPath)
    return kept && proposalFolder(kept)
  }
}

/** Tells of each file that comes, goes or changes in `folder`, until the answer is called. */
function monitored(folder: string, changed: (path: string | null) => void): () => void {
  try {
    const monitor = Gio.File.new_for_path(folder).monitor_directory(Gio.FileMonitorFlags.WATCH_MOVES, null)
    const id = monitor.connect('changed', (_monitor, file) => changed(file.get_path()))
    return () => {
      monitor.disconnect(id)
      monitor.cancel()
    }
  } catch (error) {
    console.warn('[Proposals] What comes later is seen when the game is opened again:', error)
    return () => {}
  }
}

function readJson<T>(path: string): T | null {
  const bytes = fileExists(path) ? readBinaryFile(path) : null
  if (!bytes) return null
  try {
    return JSON.parse(new TextDecoder().decode(bytes)) as T
  } catch {
    // Being written just now, or torn: the next look finds it.
    return null
  }
}
