import type { EntityDefinition } from '@pixelrpg/engine'

/**
 * `entity` with the "Character" switch on or off: only its editor labels
 * change, never what it does. Switching on remembers the template and the
 * group it had, and switching off puts them back, so a sign is a sign again.
 */
export function withCastMembership(entity: EntityDefinition, isCast: boolean): EntityDefinition {
  const { template, category, castFrom, ...rest } = entity.editorData ?? {}
  if (isCast) {
    return {
      ...entity,
      editorData: {
        ...rest,
        template: 'character',
        // The hero is made among the Characters, so anybody else is an NPC.
        category: category || 'npc',
        castFrom: { ...(template ? { template } : {}), ...(category ? { category } : {}) },
      },
    }
  }
  // Without a memory it was made as a character and stays in its group.
  return { ...entity, editorData: { ...rest, template: 'object', ...(castFrom ?? (category ? { category } : {})) } }
}
