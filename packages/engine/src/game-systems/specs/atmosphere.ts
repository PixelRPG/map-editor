import { HeldMoodSystem } from '../../systems/held-mood.system.ts'
import { MoodSystem } from '../../systems/mood.system.ts'
import { isMapMood } from '../../types/data/MapMood.ts'
import { N_ } from '../../utils/i18n.ts'
import type { GameSystemSpec } from '../game-system-spec.ts'

/**
 * `atmosphere` — the light of a place: a map or a zone of it can be in the
 * evening, at night, in a cave or in fog (`MapData.mood`, `ZoneData.mood`).
 *
 * **Owns no component.** The mood is part of the map, as its music is.
 *
 * A `change-mood` action gives the map another one for the rest of the
 * playthrough (`WorldRecord.mapMood`); a zone's own still wins.
 *
 * Switchable and dormant when off: every place is in full light and its mood
 * stays in the data. Runtime only; the editor is in full light too.
 */
export const atmosphereGameSystem: GameSystemSpec = {
  id: 'atmosphere',
  editor: {
    label: N_('Mood'),
    kidLabel: N_('Places can be dark or foggy'),
    icon: 'weather-clear-night-symbolic',
  },
  components: [],
  // Full light looks the same without it.
  reads: {
    actions: ['change-mood'],
    place: ({ mood }) => isMapMood(mood) && mood !== 'clear',
  },
  runtime: (ctx) => [
    // Before the one that shows it, which looks into the record at once.
    new HeldMoodSystem(ctx.events, () => ctx.mapResource.mapData),
    new MoodSystem(ctx.events, {
      map: () => ctx.mapResource.mapData,
      reducedMotion: ctx.reducedMotion,
      localPlayerId: ctx.localPlayerId,
    }),
  ],
}
