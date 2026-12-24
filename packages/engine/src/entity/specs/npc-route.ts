import { NPC_BEHAVIORS, type NpcBehavior, NpcRouteComponent, type NpcWaypoint } from '../../components/index.ts'
import type { ComponentData, Facing } from '../../types/data/index.ts'
import type { ComponentSpec } from '../component-spec.ts'
import { N_ } from '../../utils/i18n.ts'

/** NPC route — patrol waypoints + initial facing (split out of the old NPC kind). */
interface NpcRouteData extends ComponentData {
  type: 'npc-route'
  waypoints?: NpcWaypoint[]
  facing?: Facing
  behavior?: NpcBehavior
}

export const npcRouteSpec: ComponentSpec = {
  type: 'npc-route',
  system: 'core',
  editor: { label: N_('NPC route'), icon: 'route-symbolic', markerColor: '#66cc66', basic: true },
  fields: [
    // A bespoke waypoint-on-map editor is a follow-up; a JSON field is the
    // escape hatch until then.
    {
      key: 'behavior',
      label: N_('Behavior'),
      input: 'select',
      basic: true,
      default: 'still',
      options: [
        { value: 'still', label: N_('Stands still') },
        { value: 'wander', label: N_('Wanders around') },
        { value: 'route', label: N_('Walks its route') },
        { value: 'follow', label: N_('Follows the player') },
      ],
    },
    { key: 'waypoints', label: N_('Waypoints'), input: 'json' },
    { key: 'facing', label: N_('Initial facing'), input: 'facing' },
  ],
  build: (data) => {
    const d = data as NpcRouteData
    // `waypoints` is a free-form `json` field (and legacy migration pushes
    // `props.route` verbatim), so guard each entry to a well-formed numeric
    // tile coord before it reaches the runtime component.
    const waypoints = (Array.isArray(d.waypoints) ? d.waypoints : []).filter(isWaypoint)
    const behavior = NPC_BEHAVIORS.includes(d.behavior as NpcBehavior) ? (d.behavior as NpcBehavior) : 'still'
    return new NpcRouteComponent(waypoints, d.facing, behavior)
  },
}

/** True when a value is a `{ tileX, tileY }` pair of finite numbers. */
function isWaypoint(w: unknown): w is NpcWaypoint {
  if (w == null || typeof w !== 'object') return false
  const { tileX, tileY } = w as Record<string, unknown>
  return typeof tileX === 'number' && Number.isFinite(tileX) && typeof tileY === 'number' && Number.isFinite(tileY)
}
