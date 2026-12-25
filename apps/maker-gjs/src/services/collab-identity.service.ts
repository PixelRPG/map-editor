import type Gio from '@girs/gio-2.0'
import GObject from '@girs/gobject-2.0'
import { gettext as _ } from 'gettext'

import { lookupAppSettings } from './app-settings.ts'
import { coerceCollabColour, coerceDisplayName, neutralName } from './collab-identity.ts'
import { colourForPeer } from './collab-peer-colour.ts'

/**
 * Owns the *Together* preferences (REDESIGN.md § 4.8): the name and
 * colour this user shows up as, whether the session is advertised on the
 * local network, and whether the AI collaborator takes part.
 *
 * Same shape as {@link ThemeService} / `UiTierService` — GSettings when a
 * schema is installed, non-persistent in-memory values with a warning
 * when it is not, and GObject properties so the Preferences rows, the
 * Together dialog and the session wiring all follow one value through
 * `notify::`.
 *
 * The defaults are *derived, not stored*: an empty `collab-name` means "not
 * asked yet" (the first share or join does, see `NameAsker`), an empty
 * `collab-colour` means "a hash of the name"
 * (of the peer id as long as there is no name).
 */
export class CollabIdentityService extends GObject.Object {
  static {
    GObject.registerClass(
      {
        GTypeName: 'CollabIdentityService',
        Properties: {
          'display-name': GObject.ParamSpec.string(
            'display-name',
            'Display name',
            'The name this user appears as to everyone else in a session',
            GObject.ParamFlags.READWRITE,
            '',
          ),
          colour: GObject.ParamSpec.string(
            'colour',
            'Colour',
            "This user's cursor and roster colour, as a #rrggbb token",
            GObject.ParamFlags.READWRITE,
            '',
          ),
          'visible-nearby': GObject.ParamSpec.boolean(
            'visible-nearby',
            'Visible nearby',
            'Whether a hosted session is advertised to devices on the local network',
            GObject.ParamFlags.READWRITE,
            true,
          ),
          'assistant-enabled': GObject.ParamSpec.boolean(
            'assistant-enabled',
            'Assistant enabled',
            'Whether the AI collaborator takes part in editing',
            GObject.ParamFlags.READWRITE,
            true,
          ),
        },
      },
      CollabIdentityService,
    )
  }

  private settings: Gio.Settings | null = null
  /**
   * Values used when no schema is installed. Each setter below only
   * notifies on an actual change, exactly as `Gio.Settings` does: the
   * assistant switch mirrors the `win.toggle-assistant-paused` action
   * both ways, and a setter that notified unconditionally would make
   * that mirror oscillate forever in an unpackaged build.
   */
  private fallback = { name: '', colour: '', nearby: true, assistant: true }

  /**
   * The peer id the colour default is derived from while there is no name. Set once by the
   * session coordinator, which generates it; before that the default
   * colour falls back to the first palette entry.
   */
  private _peerId = ''

  /** Resolve the backend and start mirroring external writes. Call once at startup. */
  init(settings: Gio.Settings | null = lookupAppSettings()): void {
    this.settings = settings
    if (!settings) {
      console.warn('[CollabIdentityService] No GSettings schema — Together preferences are session-only.')
      return
    }
    settings.connect('changed::collab-name', () => this.notify('display-name'))
    settings.connect('changed::collab-colour', () => this.notify('colour'))
    settings.connect('changed::collab-visible-nearby', () => this.notify('visible-nearby'))
    settings.connect('changed::collab-assistant-enabled', () => this.notify('assistant-enabled'))
  }

  /** Tell the service which peer id to hash when no colour was chosen. */
  setPeerId(peerId: string): void {
    if (this._peerId === peerId) return
    const before = this.colour
    this._peerId = peerId
    if (this.colour !== before) this.notify('colour')
  }

  /** What to call this person as long as they have not said it. */
  get suggestedName(): string {
    return _(neutralName(this._peerId))
  }

  get hasChosenName(): boolean {
    return this.storedName !== ''
  }

  private get storedName(): string {
    return coerceDisplayName(this.settings?.get_string('collab-name') ?? this.fallback.name, '')
  }

  /**
   * The colour to use when the user has never chosen one. From the name, so
   * that a friend who comes back is the same colour: the peer id is new with
   * every start of the app.
   */
  get derivedColour(): string {
    return colourForPeer(this.storedName || this._peerId)
  }

  get displayName(): string {
    return this.storedName || this.suggestedName
  }

  set displayName(value: string) {
    const before = this.colour
    const next = coerceDisplayName(value, '')
    if (this.settings) this.settings.set_string('collab-name', next)
    else if (this.fallback.name !== next) {
      this.fallback.name = next
      this.notify('display-name')
    }
    if (this.colour !== before) this.notify('colour')
  }

  get colour(): string {
    const stored = this.settings?.get_string('collab-colour') ?? this.fallback.colour
    return coerceCollabColour(stored, this.derivedColour)
  }

  set colour(value: string) {
    const next = coerceCollabColour(value, '')
    if (this.settings) this.settings.set_string('collab-colour', next)
    else if (this.fallback.colour !== next) {
      this.fallback.colour = next
      this.notify('colour')
    }
  }

  get visibleNearby(): boolean {
    return this.settings?.get_boolean('collab-visible-nearby') ?? this.fallback.nearby
  }

  set visibleNearby(value: boolean) {
    if (this.settings) this.settings.set_boolean('collab-visible-nearby', value)
    else if (this.fallback.nearby !== value) {
      this.fallback.nearby = value
      this.notify('visible-nearby')
    }
  }

  get assistantEnabled(): boolean {
    return this.settings?.get_boolean('collab-assistant-enabled') ?? this.fallback.assistant
  }

  set assistantEnabled(value: boolean) {
    if (this.settings) this.settings.set_boolean('collab-assistant-enabled', value)
    else if (this.fallback.assistant !== value) {
      this.fallback.assistant = value
      this.notify('assistant-enabled')
    }
  }
}
