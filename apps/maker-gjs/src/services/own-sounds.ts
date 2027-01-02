import type Gtk from '@girs/gtk-4.0'
import { MOST_NOISE_SECONDS, type SoundKind } from '@pixelrpg/engine'
import { chooseSoundFile } from '@pixelrpg/gjs'
import { gettext as _ } from 'gettext'

import { presentRecordSound } from '../widgets/record-sound-dialog.ts'
import type { WindowToasts } from '../widgets/window-toasts.ts'
import { playSamples } from './own-voice.ts'
import type { PlayerOptionsService } from './player-options.service.ts'
import type { ProjectStore } from './project-store.ts'
import { MOST_SOUND_MB, type SoundFileProblem } from './sound-file-check.ts'
import { SoundMaker } from './sound-maker.ts'

export interface OwnSoundsHost {
  readonly store: Pick<ProjectStore, 'addSound' | 'soundOptions'>
  readonly toasts: Pick<WindowToasts, 'showNotice'>
  /** How loud the person here plays. */
  options(): Pick<PlayerOptionsService, 'muted' | 'volumeMaster' | 'volumeEffects'>
}

/** The sounds somebody records or adds to the open game, with the windows and the words for it. */
export function ownSounds({ store, toasts, options }: OwnSoundsHost): SoundMaker<Gtk.Widget> {
  /** As loud as the picker plays it later. */
  const play = (samples: Float32Array, onEnd: () => void) => {
    const { muted, volumeMaster, volumeEffects } = options()
    return playSamples(samples, muted ? 0 : volumeMaster * volumeEffects, onEnd)
  }
  return new SoundMaker<Gtk.Widget>({
    // Only somebody who wants a sound needs GStreamer's encoders.
    tools: () => import('./sound-files.gst.ts'),
    present: (request) => presentRecordSound(request, play),
    chooseFile: chooseSoundFile,
    nextName: (kind) => nextName(kind, new Set(store.soundOptions().sounds.map(({ label }) => label))),
    add: (kind, fileName, bytes, own) => store.addSound(kind, fileName, bytes, own),
    report: (problem, fileName) => void toasts.showNotice(problemWords(problem, fileName)),
  })
}

function nextName(kind: SoundKind, taken: ReadonlySet<string>): string {
  // Translators: what a recording is called until somebody writes a better name; %d is its number.
  const pattern = kind === 'music' ? _('My music %d') : _('My sound %d')
  let n = 1
  while (taken.has(pattern.replace('%d', String(n)))) n++
  return pattern.replace('%d', String(n))
}

function problemWords(problem: SoundFileProblem, fileName: string): string {
  const text = {
    'no-sound': _('There is no sound in “%s” that a game can play.'),
    'too-large': _('“%s” is too big. A sound can be %d MB at most.'),
    'too-long': _('“%s” is longer than %d seconds. Add it as music instead.'),
  }[problem]
  const most = problem === 'too-large' ? MOST_SOUND_MB : MOST_NOISE_SECONDS
  return text.replace('%d', String(most)).replace('%s', () => fileName)
}
