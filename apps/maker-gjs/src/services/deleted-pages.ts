import { effectiveLanguages, isCharacterEntity, resolveText } from '@pixelrpg/engine'

import type { DeletedEntity, DeletedPart } from './deleted-parts.ts'
import { spriteSetLabel } from './figures.ts'
import { partsToBringBack } from './part-comes-back.ts'
import type { ProjectStore } from './project-store.ts'
import { taskTitle } from './tasks-edit.ts'

/** The pages where something can be deleted that can be brought back there. */
export const DELETED_PAGES = [
  'maps',
  'characters',
  'things',
  'items',
  'tasks',
  'flags',
  'routines',
  'graphics',
] as const
export type DeletedPage = (typeof DELETED_PAGES)[number]

export function isDeletedPage(value: string): value is DeletedPage {
  return (DELETED_PAGES as readonly string[]).includes(value)
}

/** What was deleted on `page` and is not back yet, the last one first. */
export function deletedOn(store: ProjectStore, page: DeletedPage): DeletedPart[] {
  const isCharacter = ({ entity }: DeletedEntity) => isCharacterEntity(entity)
  switch (page) {
    case 'maps':
      return store.maps.mapsToBringBack()
    case 'characters':
      return partsToBringBack(store, 'entity').filter(isCharacter)
    case 'things':
      return partsToBringBack(store, 'entity').filter((part) => !isCharacter(part))
    case 'items':
      return partsToBringBack(store, 'item')
    case 'tasks':
      return partsToBringBack(store, 'task')
    case 'flags':
      return partsToBringBack(store, 'flag')
    case 'routines':
      return partsToBringBack(store, 'routine')
    case 'graphics':
      return store.deletedSheets.toBringBack()
  }
}

/** What a person knows it by. */
export function deletedPartName(part: DeletedPart, store: Pick<ProjectStore, 'data'>): string {
  const languages = store.data?.languages
  const locale = effectiveLanguages(languages).default
  switch (part.kind) {
    case 'map':
      return part.mapData.name?.trim() || part.reference.id
    case 'entity':
      return part.entity.name.trim() || part.entity.id
    case 'item':
      return resolveText(part.item.name, locale, locale) || part.item.id
    case 'task':
      return taskTitle(part.task, { languages }) || part.task.id
    case 'flag':
      return part.flag.name
    case 'routine':
      return part.routine.name
    case 'sheet':
      return spriteSetLabel(part.sheet.id, part.sheet)
  }
}
