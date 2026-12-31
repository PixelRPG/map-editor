import type { CheckupRow } from '../services/game-checkup.model.ts'
import { checkupOf, gameLists } from '../services/game-checkup.ts'
import type { ProjectStore } from '../services/project-store.ts'
import { type WalkAnswers, walkAnswers } from '../services/reach/walk-answers.ts'
import { isHardToRead } from '../services/skin-check.ts'
import { Asked } from './asked.ts'
import { checkWords } from './check-words.ts'
import { Refusal, type Tool } from './tool.ts'

/** What the maker itself finds wrong with the game: the Checkup of its Game page, in words. */
export const checkTool: Tool = {
  name: 'check',
  isReading: true,
  description:
    'What is wrong with the game, as the maker tells it to the person: whether one can get to the end, doors that lead ' +
    'nowhere, who cannot be reached, what waits for something nobody gives, words that are missing. Each with its place ' +
    'and what helps. Call it after a change, and before you say that something is done. It is silent where it is not ' +
    'certain, so play the way to the end as well.',
  input: { type: 'object', additionalProperties: false, properties: {} },

  async run(input, { store }) {
    new Asked(input, [])
    return { text: checkWords({ data: store.data, maps: store.mapDatas() }, await checkupNow(store)) }
  },
}

/** The rows of the Checkup for the game as it is in memory. */
export async function checkupNow(store: ProjectStore): Promise<readonly CheckupRow[]> {
  const { resource } = store
  if (!resource) throw new Refusal('No game is open.')
  const walked = toTheEnd(walkAnswers({ project: resource.data, maps: [...resource.maps.values()] }))
  const lists = gameLists(resource, { soundUsages: store.soundUsages(), locale: 'en' })
  return checkupOf(resource, lists, { walked, hardToRead: await isHardToRead(resource) })
}

function toTheEnd(work: Generator<void, WalkAnswers>): WalkAnswers {
  for (;;) {
    const { done, value } = work.next()
    if (done) return value
  }
}
