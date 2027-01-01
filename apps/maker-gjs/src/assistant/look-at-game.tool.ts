import { Asked } from './asked.ts'
import type { GameFacts } from './game-facts.ts'
import { oneNamed } from './game-names.ts'
import { gameWords, thingWords } from './game-words.ts'
import { flagWords, itemWords, taskWords } from './story-words.ts'
import { talkWords } from './talk-words.ts'
import { textWords } from './text-words.ts'
import type { Tool } from './tool.ts'

type Part = 'things' | 'talks' | 'flags' | 'items' | 'tasks' | 'words'

/** What each part tells, of all or of the one that is named. */
const PARTS: Readonly<Record<Part, (facts: GameFacts, of?: string) => string>> = {
  things: (facts, of) => thingWords(facts, of === undefined ? null : oneNamed('map', facts.data.maps, of).id),
  talks: talkWords,
  flags: (facts, of) => flagWords(facts, of === undefined ? undefined : oneNamed('flag', facts.data.flags, of)),
  items: (facts, of) => itemWords(facts, of === undefined ? undefined : oneNamed('item', facts.data.items, of)),
  tasks: (facts, of) => taskWords(facts, of === undefined ? undefined : oneNamed('task', titled(facts), of)),
  words: textWords,
}
const PART_NAMES = Object.keys(PARTS) as Part[]

/** A task has a title where the others have a name. */
const titled = ({ data }: GameFacts) => data.tasks?.map((task) => ({ ...task, name: task.title }))

/** The whole game at a glance, and each of its lists. */
export const lookAtGameTool: Tool = {
  name: 'look_at_game',
  isReading: true,
  description:
    'Begin here. Without fields: the game on one page, its maps, where each leads, who is there. With "part": ' +
    '"things" who and what is where and when, "talks" what somebody says and does, "flags" what the game remembers, who sets it and who asks for it, ' +
    '"items" where one gets them and who wants them, "tasks", "words" all one can read and what is not translated.',
  input: {
    type: 'object',
    additionalProperties: false,
    properties: {
      part: { type: 'string', enum: PART_NAMES },
      of: {
        type: 'string',
        description: 'Only this one, by its id or name: of things a map, of talks and words whoever has them.',
      },
    },
  },

  async run(input, { store }) {
    const asked = new Asked(input, ['part', 'of'])
    const [part, of] = [asked.oneOf('part', PART_NAMES), asked.text('of')]
    const facts = { data: store.data, maps: store.mapDatas() }
    if (!part) {
      if (of !== undefined) asked.refuse('of', `needs a "part": one of ${PART_NAMES.join(', ')}`)
      return { text: gameWords(facts, store.maps.startMapId()) }
    }
    return { text: PARTS[part](facts, of) }
  },
}
