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

/** What the assistant proposes for a picture or for a whole figure, as its file has it. */
export interface Proposal extends ProposedPicture {
  /** The picture as an answer names it, "garden#188", or the figure, "people-child". */
  readonly called: string
  /** The other pictures of a figure, all of its sheet; not there for a thing. */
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
}

/** The folder with the proposals for this game, beside what else is kept of it. */
export const proposalFolder = (kept: string): string => GLib.build_filenamev([kept, 'proposals'])

/** The file of the answer. The assistant writes the proposal and the app the answer, so no file has two writers. */
export const answerFile = (folder: string, name: string): string =>
  GLib.build_filenamev([folder, `${name}.answer.json`])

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
  if (one.more && other.more) return one.place.spriteSetId === other.place.spriteSetId
  return !one.more && !other.more && isSamePlace(one.place, other.place)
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
}

/** A proposal nobody has said anything to. */
export interface WaitingProposal {
  readonly at: number
  readonly place: PicturePlace | PiecePlace
  readonly isForFigure: boolean
}

/** Which ones the person knows of, by when they were made. Written by the app alone, as the answers are. */
const TOLD = 'told.json'

/** The proposals for one game, for whoever is asked. */
export class Proposals {
  constructor(
    private readonly projectPath: string,
    private readonly kept = new KeptGames(),
  ) {}

  /** The one for this picture, as large as it is now; `null` without one. */
  for(place: PicturePlace | PiecePlace, size: Size): ProposalThere | null {
    return this.latest(size, (proposal) => !proposal.more && isSamePlace(proposal.place, place))
  }

  /** The one for the figure on this sheet, whose pictures are so large now. */
  forFigure(spriteSetId: string, size: Size): ProposalThere | null {
    return this.latest(size, (proposal) => !!proposal.more && proposal.place.spriteSetId === spriteSetId)
  }

  /** Those nobody has answered, the latest first. `read` gives a picture as it is now: one that looks like that already is no proposal any more. */
  waiting(read: (place: PicturePlace | PiecePlace) => Picture | null): WaitingProposal[] {
    return this.all().flatMap(({ proposal, answer }) => {
      if (answer.state !== ProposalState.Open || answer.wish) return []
      const isLeft = picturesOf(proposal).some(({ place, change: packed }) => {
        const [now, change] = [read(place), changeOf(packed, proposal)]
        const fits = now?.width === proposal.width && now.height === proposal.height
        return fits && !!change && leftToTake(change, now).cells.length > 0
      })
      return isLeft ? [{ at: proposal.at, place: proposal.place, isForFigure: !!proposal.more }] : []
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

  private latest({ width, height }: Size, isMeant: (proposal: Proposal) => boolean): ProposalThere | null {
    for (const { name, proposal, answer } of this.all()) {
      if (proposal.width !== width || proposal.height !== height || !isMeant(proposal)) continue
      const changes = new Map<number, PixelChange>()
      for (const { place, change: packed } of picturesOf(proposal)) {
        const change = changeOf(packed, proposal)
        if (change) changes.set(tilesOf(place)[0], change)
      }
      if (changes.size > 0) return { name, at: proposal.at, why: String(proposal.why), changes, answer }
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
