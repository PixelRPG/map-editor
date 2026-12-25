/** The widget half of `preferences-dialog.probe.spec.ts`, loaded lazily so no other bundle sees `gi://`. */
import Adw from '@girs/adw-1'
import { countAlive } from '@pixelrpg/gjs/live-count'

import { CoachMarksService } from '../services/coach-marks.service.ts'
import { CollabIdentityService } from '../services/collab-identity.service.ts'
import { EditorDefaultsService } from '../services/editor-defaults.service.ts'
import { PlayerOptionsService } from '../services/player-options.service.ts'
import { ThemeService } from '../services/theme.service.ts'
import { UiTierService } from '../services/ui-tier.service.ts'
import { PreferencesDialog } from './preferences-dialog.ts'

export { hasDisplay } from './display.probe.ts'

/** How many of ten dialogs stayed after they were opened and closed, with the services of the app alive. */
export async function dialogsAlive(): Promise<number> {
  const window = new Adw.Window({ content: new Adw.Bin() })
  const [theme, tier, defaults] = [new ThemeService(), new UiTierService(), new EditorDefaultsService()]
  const [audio, identity, tips] = [new PlayerOptionsService(), new CollabIdentityService(), new CoachMarksService()]
  const alive = await countAlive(10, () => {
    const dialog = new PreferencesDialog()
    dialog.setThemeService(theme)
    dialog.setUiTierService(tier)
    dialog.setEditorDefaults(defaults)
    dialog.setAudioSettings(audio)
    dialog.setCollabIdentity(identity)
    dialog.setCoachMarks(tips, audio)
    dialog.present(window)
    dialog.force_close()
    return dialog
  })
  window.destroy()
  return alive
}
