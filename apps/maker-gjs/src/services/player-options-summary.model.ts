import {
  audibleSoundKinds,
  effectiveGameSystems,
  type GameProjectData,
  LANGUAGE_ROW,
  listedLocales,
  localeLabel,
  type MenuRow,
  type OptionsInput,
  optionRows,
  PLAYER_OPTION_DEFAULTS,
  resolveText,
} from '@pixelrpg/engine'

/** The rows a player of this game finds under Options, by the names the game gives them. */
export interface PlayerOptionsSummary {
  /** There on every device. */
  readonly always: readonly string[]
  /** There only once somebody has touched the screen. */
  readonly touch: readonly string[]
}

/** Asks the engine for the rows a new player gets, without and with a touchscreen. */
export function playerOptionsSummary(
  project: Pick<GameProjectData, 'languages' | 'sounds' | 'gameSystems'>,
  locale: string,
): PlayerOptionsSummary {
  const pages = effectiveGameSystems(project).flatMap((system) => system.pausePages ?? [])
  const input: OptionsInput = {
    options: PLAYER_OPTION_DEFAULTS,
    languages: project.languages,
    sounds: audibleSoundKinds(pages, project.sounds),
  }
  const name = ({ id, label }: MenuRow): string => {
    const text = resolveText(label, locale, 'en')
    if (id !== LANGUAGE_ROW) return text
    return `${text} (${listedLocales(project.languages).map(localeLabel).join(', ')})`
  }
  const always = optionRows(input)
  const everywhere = new Set(always.map(({ id }) => id))
  return {
    always: always.map(name),
    touch: optionRows({ ...input, touch: true })
      .filter(({ id }) => !everywhere.has(id))
      .map(name),
  }
}
