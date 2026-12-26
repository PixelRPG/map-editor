import {
  type AskedBy,
  effectiveLanguages,
  type GameProjectData,
  type MapData,
  placementById,
  projectQuestions,
  questionKey,
  resolvePlacementDefinition,
  resolveText,
} from '@pixelrpg/engine'
import type { QuestionChoice } from '@pixelrpg/gjs'

import { taskChoices } from './project-store-entities.ts'

type Project = Pick<GameProjectData, 'entityLibrary' | 'routines' | 'languages' | 'tasks'>

/** Every question of the game by its words in the game's own language, with who asks it. */
export function questionChoices(project: Project | undefined, maps: readonly MapData[]): QuestionChoice[] {
  if (!project) return []
  const { default: locale } = effectiveLanguages(project.languages)
  return projectQuestions(project, maps).map(({ askedBy, ask }) => ({
    value: questionKey(askedBy, ask.id),
    askedBy,
    askId: ask.id,
    label: resolveText(ask.prompt, locale, locale).trim(),
    detail: whoAsks(askedBy, project, maps),
    answers: ask.options.map(({ id, label }) => ({ value: id, label: resolveText(label, locale, locale).trim() })),
  }))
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

/** What else of the game a condition can ask about, by its words: the tasks and the questions. */
export function askedOptions(project: Project | undefined, maps: readonly MapData[]) {
  return {
    tasks: taskChoices(project?.tasks ?? [], effectiveLanguages(project?.languages).default),
    questions: questionChoices(project, maps),
  }
}
