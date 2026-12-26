import { EventActionsComponent } from '../../components/index.ts'
import type { ActionData } from '../../types/data/ActionData.ts'
import { actionListErrors, unknownActionsWarning } from '../../types/data/action-list.ts'
import type { ComponentData } from '../../types/data/index.ts'
import type { ComponentSpec } from '../component-spec.ts'
import { N_ } from '../../utils/i18n.ts'

/** The `actions` component data — an ordered {@link ActionData} list. */
interface ActionsData extends ComponentData {
  type: 'actions'
  actions: ActionData[]
}

/**
 * Actions — the ordered event body run when the entity's `trigger` fires.
 * The list is heterogeneous (a discriminated union), which the flat
 * field-DSL can't express, so it rides a single `json` field for
 * round-trip + a custom {@link ComponentSpec.validate} that deep-checks
 * every entry. The friendly per-action editor is `EventActionListEditor`
 * (the child's tool, hence `basic`); Full view's generated inspector
 * falls back to the raw JSON row.
 */
export const actionsSpec: ComponentSpec = {
  type: 'actions',
  system: 'core',
  editor: { label: N_('Actions'), icon: 'view-list-ordered-symbolic', markerColor: '#66ffcc', basic: true },
  needs: [{ type: 'trigger', on: 'action-button' }],
  // `basic` on a `json` field means "render through the bespoke list
  // editor" — Simple view never shows raw JSON; the widget package
  // asserts every basic json field has such an editor.
  fields: [{ key: 'actions', label: N_('Actions'), input: 'json', basic: true, default: [] }],
  // Messages are prefixed with the component type by `validateComponentData`.
  validate: (data) => {
    const list = (data as ActionsData).actions
    if (list === undefined) return []
    if (!Array.isArray(list)) return ['must be a list']
    return actionListErrors(list)
  },
  warn: (data) => unknownActionsWarning((data as ActionsData).actions),
  build: (data) => new EventActionsComponent(((data as ActionsData).actions ?? []).slice()),
}
