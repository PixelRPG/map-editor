import { tilePropertiesAt } from '../../services/tile-surface.ts'
import { AudioSystem } from '../../systems/audio.system.ts'
import { HeldMusicSystem } from '../../systems/held-music.system.ts'
import type { GameSystemSpec } from '../game-system-spec.ts'
import { N_ } from '../../utils/i18n.ts'

/**
 * `audio` — sound effects: the sounds an action, a pickup and a swing ask for.
 *
 * **Owns no component.** The fields that name a sound belong to other
 * systems and are read here: `core`'s `play-sfx` action, `inventory`'s
 * `item.pickupSound` and `combat-action`'s `weapon.sound`. Those ids resolve
 * against the project's sound bank (`GameProjectData.sounds`).
 *
 * What the whole game sounds like (a hit, a step, a door, a text window, a thing
 * that is lifted, thrown or broken) is in
 * its settings, see `services/sound-roles.ts`.
 *
 * Music: a map's `music` (bank sound id) plays while the map is on screen; a
 * door to a room with the same sound keeps it, another sound crossfades. The
 * music of a zone (`ZoneData.music`) plays instead while the hero is in it.
 *
 * A `change-music` action gives the map other music for the rest of the
 * playthrough (`WorldRecord.mapMusic`); a zone's own still wins.
 *
 * Switchable and dormant when off: a `play-sfx` action stays in the data and
 * nothing is heard. It requires nothing — with `combat-action` off there is
 * simply no swing to hear. Runtime only; the editor is silent.
 */
export const audioGameSystem: GameSystemSpec = {
  id: 'audio',
  editor: {
    label: N_('Sound'),
    kidLabel: N_('Noises when things happen'),
    icon: 'audio-volume-high-symbolic',
  },
  components: [],
  // Not the steps on a floor that says what it is made of: that is every floor.
  reads: {
    actions: ['play-sfx', 'change-music'],
    component: (data) => Boolean(data.pickupSound) || (data.type === 'weapon' && Boolean(data.sound)),
    place: ({ music }) => music !== undefined,
    tile: ({ tileProperties }) => Boolean(tileProperties?.footstepSound),
  },
  pausePages: ['sound'],
  runtime: (ctx) => [
    new HeldMusicSystem(ctx.events, ctx.sounds ?? [], () => ctx.mapResource.mapData),
    new AudioSystem(ctx.events, ctx.sounds ?? [], ctx.audio, {
      map: () => ctx.mapResource.mapData,
      config: () => ctx.config,
      ground: (tileX, tileY) => tilePropertiesAt(ctx.mapResource, tileX, tileY) as Record<string, unknown>,
      reducedMotion: ctx.reducedMotion,
      languages: ctx.languages,
      locale: ctx.locale,
      localPlayerId: ctx.localPlayerId,
    }),
  ],
}
