import Gio from '@girs/gio-2.0'
import GLib from '@girs/glib-2.0'
import {
  type Area,
  type packedChange,
  type Picture,
  type PixelChange,
  ProposalState,
  unpackedChange,
} from '@pixelrpg/drawing'

import { fileExists, namesIn, readBinaryFile, writeJsonFile } from './file-io.ts'
import { KeptGames } from './kept-games.ts'
import { type PicturePlace, type PiecePlace, tilesOf } from './picture-edits.ts'

type Packed = ReturnType<typeof packedChange>

/** What the assistant would make of a picture of the game, as its file has it. */
export interface Proposal {
  /** The picture as an answer names it, "garden#188". */
  readonly called: string
  readonly place: PicturePlace | PiecePlace
  /** One line for the person. */
  readonly why: string
  readonly width: number
  readonly height: number
  /** The pixels that are to be others than they were. */
  readonly change: Packed
  /** All of it, to tell whether it was taken as it is. */
  readonly whole: Packed
  /** When it was made: a name may come again after somebody took a proposal back. */
  readonly at: number
}

/** What the person would like to be different. */
export interface Wish {
  readonly words: string
  /** The part they had marked. */
  readonly part: Area | null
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

export function changeOf(packed: Packed, { width, height }: Pick<Picture, 'width' | 'height'>): PixelChange | null {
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

export function readAnswer(folder: string, name: string): ProposalAnswer {
  const read = readJson<ProposalAnswer>(answerFile(folder, name))
  return read && Object.values(ProposalState).includes(read.state) ? read : { state: ProposalState.Open }
}

/** A proposal for the picture somebody draws on. */
export interface ProposalThere {
  readonly name: string
  readonly at: number
  readonly why: string
  readonly change: PixelChange
  readonly answer: ProposalAnswer
}

/** The proposals for one game, for whoever is asked. */
export class Proposals {
  constructor(
    private readonly projectPath: string,
    private readonly kept = new KeptGames(),
  ) {}

  /** The one for this picture, as large as it is now; `null` without one. */
  for(place: PicturePlace | PiecePlace, { width, height }: Pick<Picture, 'width' | 'height'>): ProposalThere | null {
    const folder = this.find()
    if (!folder) return null
    for (const name of this.names(folder)) {
      const proposal = readJson<Proposal>(GLib.build_filenamev([folder, `${name}.json`]))
      if (!proposal?.place || !isSamePlace(proposal.place, place)) continue
      const change = proposal.width === width && proposal.height === height ? changeOf(proposal.change, proposal) : null
      if (!change) continue
      return { name, at: proposal.at, why: String(proposal.why), change, answer: readAnswer(folder, name) }
    }
    return null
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
    const kept = this.kept.claim(this.projectPath)
    if (!kept) return () => {}
    try {
      // The folder need not be there yet.
      const flags = Gio.FileMonitorFlags.WATCH_MOVES
      const monitor = Gio.File.new_for_path(proposalFolder(kept)).monitor_directory(flags, null)
      const id = monitor.connect('changed', () => changed())
      return () => {
        monitor.disconnect(id)
        monitor.cancel()
      }
    } catch (error) {
      console.warn('[Proposals] What comes later is seen when the page is opened again:', error)
      return () => {}
    }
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
