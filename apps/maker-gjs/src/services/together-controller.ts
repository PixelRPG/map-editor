import Adw from '@girs/adw-1'
import type Gdk from '@girs/gdk-4.0'
import type Gtk from '@girs/gtk-4.0'
import { JoinError } from '@pixelrpg/engine'
import { type CollaboratorEntry, discardWhenClosed, disposeLastFocus, makeTogether } from '@pixelrpg/gjs'
import type { WaitingPlayer } from '@pixelrpg/home-line'
import { gettext as _ } from 'gettext'

import { TogetherDialog } from '../widgets/together-dialog.ts'
import type { CollabIdentityService } from './collab-identity.service.ts'
import { buildPixelrpgJoinUrl } from './pixelrpg-url.ts'
import { cannotConnectSentence } from './session-sentences.ts'
import { MAX_GUESTS, type SessionEvents, type SessionService } from './session-service.ts'
import { buildTogetherPresentation } from './together-model.ts'
import type { WayBack } from './way-back.ts'

/**
 * The invite link for a room, or `null` when no valid link exists.
 *
 * A host's room id comes from `generateRoomId` and always builds, but a
 * joiner's arrived off the wire or out of a typed code, and
 * `buildPixelrpgJoinUrl` throws rather than hand out a link that would
 * not parse. Together shows the code regardless and just dims Copy.
 */
function safeJoinUrl(roomId: string): string | null {
  try {
    return buildPixelrpgJoinUrl(roomId)
  } catch {
    return null
  }
}

/** What the {@link TogetherController} needs from its host (the `ApplicationWindow`). */
export interface TogetherHost {
  /** The session orchestrator, or `null` until the window is mapped. */
  getSessionService(): SessionService | null
  /** The loaded project's display name, or `null` when no project is open. */
  getProjectName(): string | null
  /** Surface a transient message to the user (a toast). */
  showToast(message: string): void
  /** The same for a sentence that is too long for a toast. */
  showNotice(message: string): void
  /** The widget the dialog is parented to (the window). */
  getParentWindow(): Gtk.Widget
  /** The `Gdk.Display` for clipboard access, or `null` if unrealised. */
  getDisplay(): Gdk.Display | null
  /** Let friends into the open game. */
  startSharing(): Promise<unknown>
  /** End the session for good, also for those who still have the code. */
  stopSharing(): Promise<void>
  /** Ask what to call this person, the first time only. `false`: they went back. */
  askName(): Promise<boolean>
  /** The game is open to friends now. */
  gameShared(): void
  /** The local peer id — the roster carries everyone BUT us. */
  getSelfPeerId(): string
  /** Our colour as the others see it now. */
  getSelfColour(): string
  /** The live roster, AI first, exactly as the roster chip shows it. */
  getParticipants(): CollaboratorEntry[]
  /** peerId → the map that peer is on, already resolved to its name. */
  getPeerLocations(): ReadonlyMap<string, string>
  /** The peer the camera follows, or `null`. */
  getFollowedPeerId(): string | null
  /** Toggle camera-follow, exactly as clicking the roster chip's row does. */
  toggleFollow(peerId: string): boolean
  /** Who waits for the next run on a device of their own. */
  getWaiting(): readonly WaitingPlayer[]
  /** They are not waited for any more. */
  letGo(seat: number): void
  /** How many can play the open game together. */
  getPlayers(): number
  /** Whether the AI collaborator is paused right now. */
  isAssistantPaused(): boolean
  /** Pause or resume the AI collaborator. */
  setAssistantPaused(paused: boolean): void
  /** The user's chosen name / colour and the two Together switches. */
  getIdentity(): CollabIdentityService
  /** How a guest whose session is over gets back in; `null` when there is nothing to get back into. */
  getWayBack(): WayBack | null
  goBack(): void
  /** Out and in again: each guest gets a new copy when they come in. */
  getAnew(): Promise<void>
  /**
   * Hand a session-event unsubscribe back to the host so the window's
   * single teardown list drains it on unmap. Together's `state-changed`
   * subscription lives for the window's lifetime exactly like the other
   * SessionService subscriptions, so it belongs in the same (atomic)
   * drain rather than a separate controller lifecycle.
   */
  registerSessionUnsub(unsub: () => void): void
}

/**
 * Owns the Together dialog (REDESIGN.md § 4.7) — presence, invite and
 * stop-sharing in one surface.
 *
 * Successor to `ShareSessionController`, which drove a dialog whose
 * three pages were the session machine's own states. The difference is
 * not cosmetic: Together is live, so it has to be re-rendered on roster
 * changes as well as on session-state changes, which is why
 * {@link refresh} exists and why the window calls it from the same place
 * it refreshes the roster chip. Everything the dialog shows comes out of
 * `together-model.ts` (unit-tested, GTK-free); this class is the wiring.
 */
export class TogetherController {
  private _dialog: TogetherDialog | null = null
  private _differs: Adw.AlertDialog | null = null
  /** Guards the nearby switch against the write our own sync performs. */
  private _syncing = false

  constructor(private readonly host: TogetherHost) {}

  /**
   * Open Together. Built lazily on first call and kept for the window's
   * lifetime — re-presenting after a `closed` is a no-op on an
   * `Adw.Dialog` that is still mapped, and keeps the dialog's scroll
   * position between visits.
   *
   * Unlike the Share dialog this does NOT refuse without a project: who
   * is here and what your colour is are answerable at any time, and the
   * solo page says what is missing. Only *starting* a share needs one.
   */
  present(): void {
    const dialog = this._ensureDialog()
    if (!dialog) return
    this.refresh()
    dialog.set_title(makeTogether(this.host.getPlayers()))
    dialog.present(this.host.getParentWindow())
  }

  /** Re-render from the live session + roster. Cheap when the dialog was never opened. */
  refresh(): void {
    const dialog = this._dialog
    if (!dialog) return
    const state = this.host.getSessionService()?.getState() ?? { kind: 'idle' }
    const identity = this.host.getIdentity()
    const view = buildTogetherPresentation({
      session: {
        kind: state.kind,
        roomId: 'roomId' in state ? state.roomId : undefined,
        role: 'role' in state ? state.role : undefined,
      },
      projectName: this.host.getProjectName(),
      selfPeerId: this.host.getSelfPeerId(),
      selfName: identity.displayName,
      selfColor: this.host.getSelfColour(),
      participants: this.host.getParticipants(),
      waiting: this.host.getWaiting(),
      followedPeerId: this.host.getFollowedPeerId(),
      places: MAX_GUESTS + 1,
      locations: this.host.getPeerLocations(),
      shareUrlFor: safeJoinUrl,
      wayBack: this.host.getWayBack(),
    })
    this._syncing = true
    try {
      dialog.nearbyRow.set_active(identity.visibleNearby)
      dialog.sync(view, this.host.isAssistantPaused())
    } finally {
      this._syncing = false
    }
  }

  /** The session is over. `close` takes Together down too: the person did not end it there. */
  sessionEnded(close: boolean): void {
    this._differs?.force_close()
    this._differs = null
    if (close) this.close()
  }

  /** It says itself that somebody is on the way in, and has the button to stop that. */
  get isOpen(): boolean {
    return this._dialog?.get_mapped() === true
  }

  /** What is to be seen now is behind Together. */
  close(): void {
    if (this._dialog?.get_root()) this._dialog.close()
  }

  /**
   * A guest's game is not the same as the host's any more. A new copy makes it
   * the same again, so it is the guest who does something; the others build on.
   */
  sayGamesDiffer({ role, peerName }: SessionEvents['games-differ']): void {
    if (this.host.getSessionService()?.getState().kind !== 'connected') return
    // One is enough: the others can wait until this one is read.
    this._differs?.force_close()
    const dialog = new Adw.AlertDialog({ heading: _('Your games are not the same any more') })
    if (role === 'host') {
      const who = peerName ?? _('Somebody')
      dialog.body = _('%s can get the game anew with one press. You can go on.').replace('%s', () => who)
      dialog.add_response('later', _('OK'))
    } else {
      dialog.body = _('Get the game anew. Then you have the same one as everybody else.')
      dialog.add_response('later', _('Later'))
      // Translators: a button. The game of the friend comes once more, whole.
      dialog.add_response('anew', _('Get it anew'))
      dialog.set_response_appearance('anew', Adw.ResponseAppearance.SUGGESTED)
    }
    dialog.set_close_response('later')
    dialog.set_default_response(role === 'host' ? 'later' : 'anew')
    dialog.connect('response', (_dialog, response) => {
      if (this._differs === dialog) this._differs = null
      if (response === 'anew') void this.host.getAnew()
    })
    this._differs = dialog
    discardWhenClosed(dialog).present(this.host.getParentWindow())
  }

  /** Drop the dialog's handlers on window teardown. */
  release(): void {
    if (!this._dialog) return
    this._dialog.release()
    // Closed and kept for the next time, which does not come. An open one goes with the window.
    if (!this._dialog.get_mapped()) disposeLastFocus(this._dialog)
  }

  private _ensureDialog(): TogetherDialog | null {
    if (this._dialog) return this._dialog
    const svc = this.host.getSessionService()
    if (!svc) return null

    const dialog = new TogetherDialog()
    dialog.connect('start-requested', () => {
      void this.share()
    })
    dialog.connect('back-requested', () => this.host.goBack())
    dialog.connect('let-go-requested', (_dialog, seat) => this.host.letGo(seat))
    dialog.connect('stop-requested', () => {
      void this._stopShare()
    })
    dialog.connect('copy-requested', () => {
      const display = this.host.getDisplay()
      if (!display) return
      if (dialog.copyShareUrlToClipboard(display)) this.host.showToast(_('Invite link copied.'))
    })
    dialog.connect('follow-toggled', (_dialog, peerId) => {
      const isThere = this.host.toggleFollow(peerId)
      this.refresh()
      // The map they are on is behind this.
      if (isThere) dialog.close()
    })
    // Only the pause action, not the preference beside it: the action is
    // the single writer and persists the preference itself, so pausing
    // from here, from the primary menu and from the roster chip all end
    // up saying the same thing.
    dialog.connect('assistant-toggled', (_dialog, enabled) => {
      this.host.setAssistantPaused(!enabled)
      this.refresh()
    })
    dialog.nearbyRow.connect('notify::active', () => {
      if (this._syncing) return
      this.host.getIdentity().visibleNearby = dialog.nearbyRow.get_active()
    })

    // Mirror SessionService state into the dialog so hosting transitions
    // are visible live. Registered into the host's teardown list so it
    // drains with the other session subscriptions.
    this.host.registerSessionUnsub(svc.on('state-changed', () => this.refresh()))

    this._dialog = dialog
    return dialog
  }

  /** Let friends in. Answers whether they can come now. */
  async share(): Promise<boolean> {
    if (!(await this.host.askName())) return false
    if (!this.host.getSessionService() || this.host.getProjectName() == null) {
      this.host.showToast(_('Open a project before sharing it.'))
      return false
    }
    let isShared = false
    try {
      await this.host.startSharing()
      isShared = true
      this.host.gameShared()
    } catch (err) {
      console.warn('[TogetherController] sharing did not start:', err)
      if (err instanceof JoinError && err.problem === 'unsupported') {
        // On a phone the dialog would cover the sentence, and there is nothing to do in it here.
        this.close()
        this.host.showNotice(cannotConnectSentence())
      } else this.host.showToast(_('Sharing did not start. Please try again.'))
    }
    this.refresh()
    return isShared
  }

  /** The window says that it is over, in the same words as when the other person ends it. */
  private async _stopShare(): Promise<void> {
    await this.host.stopSharing()
  }
}
