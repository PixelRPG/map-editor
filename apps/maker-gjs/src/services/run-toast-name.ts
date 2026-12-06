import { type ItemDefinition, resolveText } from '@pixelrpg/engine'

/** The declared item's name in the run's language, or `null` for an id the project does not declare. */
export function declaredItemName(
  items: readonly ItemDefinition[] | undefined,
  itemId: string,
  locale: string,
  defaultLocale: string,
): string | null {
  const item = items?.find((i) => i.id === itemId)
  return item ? resolveText(item.name, locale, defaultLocale) : null
}
