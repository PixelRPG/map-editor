import {
  type AskedBy,
  effectiveLanguages,
  type GameProjectData,
  type LocalizedText,
  type MapData,
  playersOf,
  placementById,
  projectQuestions,
  questionKey,
  resolvePlacementDefinition,
  resolveText,
} from '@pixelrpg/engine'
import type { QuestionChoice } from '@pixelrpg/gjs'

import { taskChoices } from './project-store-entities.ts'

type Project = Pick<GameProjectData, 'entityLibrary' | 'routines' | 'languages' | 'tasks' | 'gameSystems'>

/** Every question of the game by its words in the game's own language, with who asks it and after which answer. */
export function questionChoices(project: Project | undefined, maps: readonly MapData[]): QuestionChoice[] {
  if (!project) return []
  const { default: locale } = effectiveLanguages(project.languages)
  const words = (text: LocalizedText) => resolveText(text, locale, locale).trim()
  const choices = projectQuestions(project, maps).map(({ askedBy, ask, after }) => ({
    value: questionKey(askedBy, ask.id),
    askedBy,
    askId: ask.id,
    label: words(ask.prompt),
    detail: whoAsks(askedBy, project, maps),
    after: after.map(words).filter(Boolean).join(' › '),
    answers: ask.options.map(({ id, label }) => ({ value: id, label: words(label) })),
  }))
  return numbered(choices)
}

/** Those that still look the same, one after another in one talk, are counted. */
function numbered(choices: readonly QuestionChoice[]): QuestionChoice[] {
  const lookOf = ({ label, detail, after }: QuestionChoice) => [label, detail, after].join('\n')
  return choices.map((choice) => {
    const alike = choices.filter((other) => lookOf(other) === lookOf(choice))
    if (alike.length === 1) return choice
    return { ...choice, detail: `${choice.detail} (${alike.indexOf(choice) + 1})` }
  })
}

function whoAsks(askedBy: AskedBy, { entityLibrary = [], routines = [] }: Project, maps: readonly MapData[]): string {
  const { id } = askedBy
  if (askedBy.kind === 'routine') return routines.find((routine) => routine.id === id)?.name ?? id
  if (askedBy.kind === 'thing') return entityLibrary.find((entity) => entity.id === id)?.name ?? id
  const map = maps.find((known) => known.id === askedBy.mapId)
  const placement = placementById(map, id)
  const name = placement && resolvePlacementDefinition(placement, entityLibrary)?.name.trim()
  return [name, map?.name?.trim() || map?.id].filter(Boolean).join(' · ')
}

/** What else of the game a condition can ask about: the tasks and the questions by their words, and how many can play. */
export function askedOptions(project: Project | undefined, maps: readonly MapData[]) {
  return {
    tasks: taskChoices(project?.tasks ?? [], effectiveLanguages(project?.languages).default),
    questions: questionChoices(project, maps),
    players: playersOf(project ?? {}),
  }
}
