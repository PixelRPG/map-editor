import {
  type Area,
  changeBetween,
  drawingOf,
  emptyPicture,
  leftToTake,
  packedChange,
  type Picture,
  type PixelChange,
  ProposalState,
  withChange,
} from '@pixelrpg/drawing'

import { deleteFile } from '../services/file-io.ts'
import { tilesOf } from '../services/picture-edits.ts'
import {
  answerFile,
  changeOf,
  forCopy,
  isForSame,
  picturesOf,
  type Proposal,
  type ProposalAnswer,
  readAnswer,
  type Wish,
} from '../services/proposals.ts'
import type { Asked } from './asked.ts'
import { viewOf } from './figure-views.ts'
import { gone, paperOver, readOf, seenAt } from './keep-instead.ts'
import { inWords } from './looks.ts'
import { NumberedFiles } from './numbered-files.ts'
import type { Paper } from './papers.ts'
import { figureChange } from './propose-for-figure.ts'
import { type Answer, Refusal } from './tool.ts'
import type { SheetOfGame, Workbench } from './workbench.ts'

/** It stands beside the picture, on a phone in up to three lines. */
const LONGEST_WHY = 90

/** What the assistant proposes for pictures of a game, beside the game, with what the person said to it. */
export class KeptProposals extends NumberedFiles<Proposal> {
  protected readonly letter = 'p'
  protected readonly kind = { name: 'proposal', madeBy: '"keep_picture" with "propose_for"' }

  override keep(proposal: Proposal): string {
    const older = this.names().filter((name) => {
      const other = this.find(name)
      return isForSame(other, proposal) || isForSame(forCopy(other, this.answerTo(name).place), proposal)
    })
    // First the new one: its number is above all there are, so no name means two proposals.
    const name = super.keep(proposal)
    for (const one of older) this.drop(one)
    return name
  }

  override drop(name: string): void {
    const folder = this.folder()
    super.drop(name)
    if (folder) deleteFile(answerFile(folder, name))
  }

  answerTo(name: string): ProposalAnswer {
    const folder = this.folder()
    return folder ? readAnswer(folder, name) : { state: ProposalState.Open }
  }
}

/** Shows `paper` to the person beside the picture or the figure `called`, and changes nothing. */
export async function proposed(bench: Workbench, paper: Paper, called: string, asked: Asked): Promise<Answer> {
  const why = asked.neededText('why').replace(/\s+/g, ' ').trim() || asked.refuse('why', 'is empty')
  if (why.length > LONGEST_WHY) asked.refuse('why', `has ${why.length} letters, and there is room for ${LONGEST_WHY}`)
  const [, id, rest] = /^([^#:/]+)(.*)$/.exec(called.trim()) ?? []
  const sheet = id ? await bench.sheet(id) : null
  if (sheet?.data.kind === 'character') {
    if (rest)
      asked.refuse(
        'propose_for',
        `is "${called}", a part of a figure. Name all of it, "${id}"; the views say which side they are`,
      )
    return proposedForFigure(bench, paper, sheet, why)
  }
  const { found, place, now, next, change } = await paperOver(bench, paper, called, 'propose_for')
  const name = bench.proposals.keep({
    ...{ called: found, place, why },
    ...{ width: now.width, height: now.height },
    change: packedChange(change),
    whole: packedChange(changeBetween(emptyPicture(now), next)),
    at: Date.now(),
  })
  return { text: `Proposed as ${name} for "${found}", ${seenAt(bench, place)}. ${nothingYet(name)}` }
}

function proposedForFigure(bench: Workbench, paper: Paper, sheet: SheetOfGame, why: string): Answer {
  const { id, data } = sheet
  const { pictures, isCut } = figureChange(bench, paper, sheet)
  const [first, ...more] = pictures
  if (!first) throw new Refusal(`"${id}" looks like that already.`)
  const name = bench.proposals.keep({
    ...{ called: id, ...first, more, why },
    ...{ width: data.spriteWidth, height: data.spriteHeight },
    at: Date.now(),
  })
  const drawn = Object.keys(paper.views).length
  const along = pictures.length > drawn ? ' What is on no view goes along with the side it belongs to.' : ''
  const cut = isCut
    ? ' In some steps the uppermost row has no room and is left out; a view "down-1" shows that step.'
    : ''
  return {
    text: `Proposed as ${name} for "${id}", ${pictures.length} of its pictures.${along}${cut} ${nothingYet(name)}`,
  }
}

const nothingYet = (name: string) =>
  'Nothing is changed: the maker tells the person, who sees it on the drawing page. ' +
  `{"proposal": "${name}"} says what they did with it.`

export function withdrawn({ proposals }: Workbench, name: string): Answer {
  const { called } = proposals.find(name)
  const { state } = proposals.answerTo(name)
  proposals.drop(name)
  return {
    text: `"${name}" for "${called}" is not shown any more.${isIn(state) ? ' What was taken of it stays.' : ''}`,
  }
}

/** In place of a name: each proposal there is. */
export const ALL_PROPOSALS = 'all'

/** A line or two for each, the latest first. */
export function allAnswers(bench: Workbench): Answer {
  const names = bench.proposals.names().reverse()
  if (names.length === 0) return { text: 'There is no proposal: "propose_for" makes one.' }
  const told = names.map((name) => {
    try {
      return answered(bench, name).text
    } catch (error) {
      if (error instanceof Refusal) return error.message
      throw error
    }
  })
  return { text: told.join('\n') }
}

/** What the person did with it, for whoever asks: nobody can tell a model by itself. */
export function answerTo(bench: Workbench, name: string): Answer {
  const { text, here, now, isChanged } = answered(bench, name)
  return { text: [text, ...(isChanged ? [asItIs(here, now)] : [])].join('\n') }
}

function answered(bench: Workbench, name: string) {
  const proposal = bench.proposals.find(name)
  const { state, wish, place: copy } = bench.proposals.answerTo(name)
  const { why, width, height } = proposal
  const here = { ...forCopy(proposal, copy), called: copy ? nameOfCopy(proposal, copy) : proposal.called }
  const seen = picturesOf(here).map(({ place, change: packed, whole: all }) => {
    const now = readOf(bench, place) ?? gone(here.called)
    const [change, whole] = [changeOf(packed, proposal), changeOf(all, proposal)]
    if (!change || !whole || now.width !== width || now.height !== height) {
      throw new Refusal(`"${name}" does not fit "${here.called}" any more. Propose again for it as it is now.`)
    }
    return { now, change, isAsIs: changeBetween(now, withChange(emptyPicture(now), whole)).cells.length === 0 }
  })
  const isAsIs = seen.every((one) => one.isAsIs)
  const side = wish && proposal.more ? sideWords(bench, here, wish) : ''
  const said = wish && `The person says what should be different: "${wish.words}"${side}${whereWords(wish.part)}.`
  const kind = proposal.more ? 'figure' : 'picture'
  const where = copy ? `for one place alone, which has a ${kind} of its own now, "${here.called}": ` : ''
  const again = copy ? `for "${here.called}"` : `for the same ${kind}`
  const lines = [
    `"${name}" for "${proposal.called}" ("${why}"): ${where}${stateWords(state, isAsIs, countWords(seen))}`,
    ...(said ? [said, `Propose again ${again}; it takes the place of this one.`] : []),
  ]
  return { text: lines.join('\n'), here, now: seen[0].now, isChanged: isIn(state) && !isAsIs }
}

/** As an answer names a picture, or a figure. */
const nameOfCopy = ({ more }: Proposal, copy: NonNullable<ProposalAnswer['place']>): string =>
  more ? copy.spriteSetId : `${copy.spriteSetId}#${tilesOf(copy)[0]}`

/** A figure has more pictures than an answer has room for. */
const asItIs = ({ called, more }: Proposal, now: Picture): string =>
  more
    ? `Look at "${called}/standing" and "${called}/walk" to see it as it is now.`
    : ['As it is now:', inWords([{ name: called, drawing: drawingOf(now) }], null)].join('\n')

/** Which picture of the figure they had before them. */
function sideWords({ store }: Workbench, { place }: Proposal, { spriteId }: Wish): string {
  const data = store.resource?.spriteSets.get(place.spriteSetId)?.data
  const view = data && spriteId !== undefined ? viewOf(data, spriteId) : undefined
  return view ? `, looking at "${view}"` : ''
}

const isIn = (state: ProposalState) => state === ProposalState.Taken || state === ProposalState.Part

function stateWords(state: ProposalState, isAsIs: boolean, count: string): string {
  switch (state) {
    case ProposalState.Taken:
      return isAsIs ? 'taken as it is.' : `taken, and drawn on besides. ${count}`
    case ProposalState.Part:
      return `a part of it was taken. ${count}`
    case ProposalState.TurnedDown:
      return 'turned down.'
    default:
      return 'neither taken nor turned down yet. The person sees it on the drawing page of the maker.'
  }
}

function countWords(seen: readonly { readonly change: PixelChange; readonly now: Picture }[]): string {
  const sum = (count: (one: (typeof seen)[number]) => number) => seen.reduce((all, one) => all + count(one), 0)
  const all = sum(({ change }) => change.cells.length)
  const left = sum(({ change, now }) => leftToTake(change, now).cells.length)
  return left === all ? 'Nothing of it is there any more.' : `${all - left} of its ${all} pixels are there.`
}

function whereWords(part: Area | null): string {
  if (!part) return ''
  const { row, column, width, height } = part
  return `, and marked row ${row}-${row + height - 1} column ${column}-${column + width - 1}`
}
