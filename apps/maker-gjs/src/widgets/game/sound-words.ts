import { gettext as _ } from 'gettext'

import type { SoundUsageRow } from '../../services/game-sounds.model.ts'

/** Where a sound is played, as the second line of its row. */
export function soundUsageWords({ via, mapName }: Pick<SoundUsageRow, 'via' | 'mapName'>): string {
  const sentences: Record<SoundUsageRow['via'], [plain: string, onMap: string]> = {
    'play-sfx': [_('Plays it'), _('Plays it, on %s')],
    'change-music': [_('Changes the music to it'), _('Changes the music to it, on %s')],
    pickup: [_('When it is picked up'), _('When it is picked up, on %s')],
    swing: [_('When it is swung'), _('When it is swung, on %s')],
    music: [_('Music here'), _('Music here, on %s')],
    ground: [_('Steps on this ground'), _('Steps on this ground')],
    hit: [_('When somebody is hit'), _('When somebody is hit')],
    step: [_('Steps'), _('Steps')],
    door: [_('Going through a door'), _('Going through a door')],
    words: [_('When words appear'), _('When words appear')],
    lift: [_('When something is lifted'), _('When something is lifted')],
    throw: [_('When something is thrown'), _('When something is thrown')],
    break: [_('When something breaks'), _('When something breaks')],
    splash: [_('When something falls into the water'), _('When something falls into the water')],
    stars: [_('When an enemy sees stars'), _('When an enemy sees stars')],
  }
  const [plain, onMap] = sentences[via]
  return mapName ? onMap.replace('%s', () => mapName) : plain
}
