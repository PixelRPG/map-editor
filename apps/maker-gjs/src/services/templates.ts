import { type GameProjectData, N_ } from '@pixelrpg/engine'
import GLib from '@girs/glib-2.0'
import { APP_FILES } from '../constants.ts'

/**
 * Descriptor for a starter template surfaced in the welcome view.
 *
 * Templates are **real workspace packages** under `games/<id>/`, each
 * with its own `game-project.json`, `maps/`, and optionally `spritesets/`.
 * Picking a template opens the corresponding project for editing — the
 * same code path as "Open Project" with a different starting file.
 *
 * Two flows route through templates:
 * - **New Project** → scaffolds a fresh copy of the `blank-starter`
 *   template into a user-chosen folder, then opens it (see
 *   `project-scaffold.ts`).
 * - **Start from Template** (welcome cards) → opens the picked template
 *   directly.
 */
export interface ProjectTemplate {
  /** Stable id used by `template-selected` signals. */
  id: string
  /** Display name in the welcome card. */
  name: string
  /** Caption beneath the name. */
  caption: string
  /**
   * Absolute filesystem path to the template's `game-project.json`.
   * Under {@link TEMPLATES_ROOT}.
   */
  projectPath: string
  /** Tint colour used as the card preview fallback (e.g. blank scenes). */
  accentColor: string
  /** Whether this is the "blank" template used by *New Project*. */
  isBlank?: boolean
  /** `example` is a finished game to look at, `starter` is a place to begin. */
  kind: 'example' | 'starter'
}

export const TEMPLATES_ROOT = APP_FILES.games

/**
 * Captions live in each template's `package.json`, which xgettext does not
 * read; listing them here puts them in the catalogue (the card translates at
 * the use site).
 */
export const TEMPLATE_CAPTION_MSGIDS: readonly string[] = [
  N_('Good first game'),
  N_('The vegetables have run away — help Granny'),
  N_('An example game — look around and change it'),
]

/**
 * Roguelike tile the New game opens with in hand: one red flower, clearly not
 * the plain floor. The meadow shows around it; the pieces of the flower bed
 * have a darker ground painted in, and each tap would leave a dark square.
 */
export const NEW_GAME_BRUSH_TILE = 542

/**
 * `kind` and the child-facing `caption` live in the template's own
 * `package.json` (`pixelrpg` field), next to the content they describe.
 */
function readTemplateMeta(
  dir: string,
  fallbackKind: ProjectTemplate['kind'],
): { kind: ProjectTemplate['kind']; caption: string } {
  try {
    const [ok, bytes] = GLib.file_get_contents(`${TEMPLATES_ROOT}/${dir}/package.json`)
    if (ok) {
      const meta = JSON.parse(new TextDecoder().decode(bytes))?.pixelrpg
      if (meta?.kind === 'example' || meta?.kind === 'starter') {
        return { kind: meta.kind, caption: typeof meta.caption === 'string' ? meta.caption : '' }
      }
    }
  } catch {
    // Unreadable metadata only costs the caption; the card still opens.
  }
  return { kind: fallbackKind, caption: '' }
}

/** New game comes first: it is already paintable (it ships the Roguelike tiles and a floor). */
export const STARTER_TEMPLATES: ProjectTemplate[] = [
  {
    id: 'blank-starter',
    name: N_('New game'),
    ...readTemplateMeta('blank-starter', 'starter'),
    projectPath: `${TEMPLATES_ROOT}/blank-starter/game-project.json`,
    accentColor: '#535c68',
    isBlank: true,
  },
  {
    id: 'harvest',
    name: N_('Runaway Harvest'),
    ...readTemplateMeta('harvest', 'example'),
    projectPath: `${TEMPLATES_ROOT}/harvest/game-project.json`,
    accentColor: '#4da843',
  },
  {
    id: 'kokiri-forest',
    name: 'Kokiri Forest',
    ...readTemplateMeta('zelda-like', 'example'),
    projectPath: `${TEMPLATES_ROOT}/zelda-like/game-project.json`,
    accentColor: '#3d6b3a',
  },
]

/** Convenience: look up the template used by the *New Project* flow. */
export function findBlankTemplate(): ProjectTemplate | null {
  return STARTER_TEMPLATES.find((t) => t.isBlank) ?? null
}

/** The project of the blank starter as it is shipped; `null` when it cannot be read. */
export function readBlankStarter(): GameProjectData | null {
  try {
    const path = findBlankTemplate()?.projectPath
    return path ? JSON.parse(new TextDecoder().decode(GLib.file_get_contents(path)[1])) : null
  } catch {
    return null
  }
}

/** Convenience: look up a template by id. */
export function findTemplateById(id: string): ProjectTemplate | null {
  return STARTER_TEMPLATES.find((t) => t.id === id) ?? null
}
