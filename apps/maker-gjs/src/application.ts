import Adw from '@girs/adw-1'
import Gdk from '@girs/gdk-4.0'
import Gio from '@girs/gio-2.0'
import GLib from '@girs/glib-2.0'
import GObject from '@girs/gobject-2.0'
import Gtk from '@girs/gtk-4.0'
import GLibUnix from 'gi://GLibUnix?version=2.0&optional'
import { installDevtools } from '@gjsify/devtools'
import { discardWhenClosed } from '@pixelrpg/gjs'
import applicationStyle from './application.css'
import { APP_FILES, APPLICATION_ID, PACKAGE_VERSION, RESOURCES_PATH } from './constants.ts'
import { sanitizeInstanceId } from './instance-id.ts'
import { CollabIdentityService } from './services/collab-identity.service.ts'
import { ControlDbusService } from './services/control-dbus.service.ts'
import { CONTROL_VARIABLE, isControlAskedFor } from './services/control-door.ts'
import { lookupAppSettings } from './services/app-settings.ts'
import { playerIdentity } from './services/player-identity.ts'
import { CoachMarksService } from './services/coach-marks.service.ts'
import { PlayerOptionsService } from './services/player-options.service.ts'
import { FigureDoor } from './services/figure-door.ts'
import { onEndSignal } from './services/end-signals.ts'
import { EditorDefaultsService } from './services/editor-defaults.service.ts'
import { type PixelrpgIntent, pickPixelrpgIntent } from './services/pixelrpg-url.ts'
import { coerceThemePreference } from './services/theme-preference.ts'
import { ThemeService } from './services/theme.service.ts'
import { UiTierService } from './services/ui-tier.service.ts'
import { ApplicationWindow, PreferencesDialog } from './widgets/index.ts'

/**
 * Typed view of the signals {@link Application} registers, layered on the parent's
 * own so inherited signals keep their argument lists.
 *
 * `@girs` 5 dropped the permissive `connect(signal: string, …)` overload
 * every generated class carried, so a class that registers its own signals
 * now has to spell them out — `SignalMethods` refines the inherited method
 * rather than replacing it at run time.
 */
export interface ApplicationSignals extends Adw.Application.SignalSignatures {
  'pixelrpg-intent': (action: string, target: string) => void
}

export class Application extends Adw.Application {
  /**
   * Intent extracted from a `pixelrpg://...` URL invocation on launch
   * (or any subsequent `command-line` activation while a single
   * instance is already running). Initially null; consumers — the
   * Welcome view today, future SessionService integration tomorrow
   * — call `consumePendingIntent()` once they're ready to act on it
   * so the intent isn't applied twice if the user re-presents the
   * window.
   */
  private pendingIntent: PixelrpgIntent | null = null

  /**
   * Permanent `org.pixelrpg.maker.Control` D-Bus interface (status +
   * screenshot). Exported in {@link onStartup} once the session-bus
   * connection is up, torn down on `shutdown`. Navigation/commands ride
   * the standard `org.gtk.Actions` interface GtkApplication exports for
   * free, so they need no code here.
   */
  private control: ControlDbusService | null = null
  private readonly figureDoor = new FigureDoor({
    projectPath: () => this.makerWindow?.openGamePath ?? null,
    isAssistantPaused: () => this.makerWindow?.control.isAssistantPaused() ?? false,
    do: async (deed) => (await this.makerWindow?.doForFigure(deed)) ?? { problem: { kind: 'closed' } },
  })

  /**
   * Auto/light/dark preference (GSettings `theme` key → Adw.StyleManager).
   * Constructed eagerly so actions can wire against it; the settings
   * backend + style application happen in {@link onStartup} via `init()`
   * once libadwaita is up.
   */
  readonly themeService = new ThemeService()

  /**
   * Simple view / Full view (GSettings `ui-tier` key). Same lifecycle as
   * the theme: constructed eagerly so the stateful `app.full-view` action
   * can wire against it, backed by the shared settings in {@link onStartup}.
   */
  readonly uiTierService = new UiTierService()

  /**
   * Editing defaults a session opens with (GSettings `show-grid-default`).
   * Same lifecycle as the theme and the tier; read by the window when it
   * installs `win.toggle-grid`.
   */
  readonly editorDefaultsService = new EditorDefaultsService()
  readonly coachMarksService = new CoachMarksService()
  /** Volumes, captions, game language and hand (GSettings); handed to every test run's engine. */
  readonly playerOptionsService = new PlayerOptionsService()

  /**
   * The name, colour and two switches of Preferences › Together — who
   * this user is to everyone else in a session. Same lifecycle as the
   * theme and the tier; read by the window's session coordinator when it
   * builds a `CollabSession`, and by the Together dialog.
   */
  readonly collabIdentityService = new CollabIdentityService()

  /**
   * Who the person at this keyboard is in a game's save record
   * (GSettings `player-id`) — the key the engine files `players[id]`
   * under. Read once in {@link onStartup}, because the first read is
   * also the write that creates it: asking twice before the window
   * exists would be two ids for one person. `undefined` until then;
   * the engine falls back to its own default.
   */
  private _playerId: string | undefined

  /** The save-record key of the local player; `undefined` before startup. */
  get playerId(): string | undefined {
    return this._playerId
  }

  static {
    GObject.registerClass(
      {
        GTypeName: 'Application',
        Signals: {
          'pixelrpg-intent': { param_types: [GObject.TYPE_STRING, GObject.TYPE_STRING] },
        },
      },
      Application,
    )
  }

  declare connect: GObject.SignalMethods<this, ApplicationSignals>['connect']
  declare connect_after: GObject.SignalMethods<this, ApplicationSignals>['connect_after']
  declare emit: GObject.SignalMethods<this, ApplicationSignals>['emit']

  constructor() {
    // PIXELRPG_INSTANCE (set only by the devtools orchestrator) gives this
    // process a distinct app-id — and therefore a distinct D-Bus name +
    // Control object path — so several makers can run side by side for
    // collaboration testing. Empty/unset = the normal single instance.
    const instance = GLib.getenv('PIXELRPG_INSTANCE')
    const applicationId = instance ? `${APPLICATION_ID}.${sanitizeInstanceId(instance)}` : APPLICATION_ID
    super({
      applicationId,
      // HANDLES_COMMAND_LINE so the `x-scheme-handler/pixelrpg`
      // .desktop entry can re-dispatch to the running instance
      // when the user clicks `pixelrpg://join/<roomid>` in a
      // browser / chat. `vfunc_command_line` below parses argv
      // for the URL and emits `pixelrpg-intent`.
      flags: Gio.ApplicationFlags.HANDLES_COMMAND_LINE,
    })
    // Pin the resource base path so a per-instance app-id doesn't move
    // where GTK auto-loads resources from (defaults to the app-id path).
    this.set_resource_base_path('/org/pixelrpg/maker')
    // Before the start and not in `startup`: GTK adds the icon path of this app
    // first and reads the icon theme in a thread of its own. A theme read before
    // the icons are there stays without them until the app is closed.
    this.initResources()
    this.onStartup = this.onStartup.bind(this)
    this.connect('startup', this.onStartup)
    this.connect('shutdown', () => {
      // Quitting ends the main loop without closing the windows first.
      this.saveAll()
      this.control?.unexport()
      this.figureDoor.close()
    })
    this.initActions()
  }

  protected onStartup(): void {
    this.initStyles()
    // There is nobody to ask any more, so what cannot be saved is lost, as with "Close anyway".
    onEndSignal(GLibUnix?.signal_add, () => {
      this.saveAll()
      void this.quitForGood(false)
    })
    // One Gio.Settings for every key; `null` (schema not found) makes
    // all three services fall back to in-memory values with a warning.
    const settings = lookupAppSettings()
    this.themeService.init(settings)
    this.uiTierService.init(settings)
    this.editorDefaultsService.init(settings)
    this.coachMarksService.init(settings)
    this.playerOptionsService.init(settings)
    this.collabIdentityService.init(settings)
    // Not a service: one value, generated on first read and then fixed.
    this._playerId = playerIdentity(settings)
    if (isControlAskedFor(GLib.getenv(CONTROL_VARIABLE))) this.initControlInterface()
    this.openFigureDoor()
    // Opt-in @gjsify/devtools control plane (`org.gjsify.Devtools`) — the
    // standard interface `gjsify debug` (MCP) + a `gdbus` Screenshot speak,
    // adding DumpTree/GetProperty/ListActions/DumpCss alongside the app's own
    // `org.pixelrpg.maker.Control`. No-op unless `GJSIFY_DEVTOOLS` is set
    // (`installDevtools` gates on it via `GLib.getenv`), so it is safe to leave
    // in release builds. Guarded so a devtools hiccup never blocks startup.
    try {
      installDevtools(this)
    } catch (error) {
      console.warn(`[Application] @gjsify/devtools setup skipped: ${error}`)
    }
  }

  /**
   * Export the `org.pixelrpg.maker.Control` D-Bus interface so external
   * tooling (the MCP bridge, `gdbus`, scripts) can inspect and screenshot
   * the running editor, where {@link isControlAskedFor}. Best-effort: skipped when there is no
   * session-bus connection (e.g. launched without a bus). The standard
   * `org.gtk.Actions` interface for `app.*` / `win.*` actions is exported
   * automatically by GtkApplication and needs no code here.
   */
  protected initControlInterface(): void {
    const connection = this.get_dbus_connection()
    const objectPath = this.get_dbus_object_path()
    if (!connection || !objectPath) {
      console.warn('[Application] No D-Bus connection; Control interface not exported')
      return
    }
    try {
      this.control = new ControlDbusService(this)
      this.control.export(connection, `${objectPath}/control`)
      console.log(`[Application] Exported ${objectPath}/control (org.pixelrpg.maker.Control)`)
    } catch (error) {
      console.warn(`[Application] Failed to export Control interface: ${error}`)
    }
  }

  /** Always there, unlike the control interface: it only takes what an assistant draws for a figure or a picture of the open game. */
  protected openFigureDoor(): void {
    const connection = this.get_dbus_connection()
    if (!connection) return
    try {
      this.figureDoor.open(connection)
    } catch (error) {
      console.warn('[Application] An assistant cannot give figures pictures while a game is open:', error)
    }
  }

  /** Load + register the bundled GResource so app metainfo, icons, etc.
   * resolve under `/org/pixelrpg/maker/…`. */
  protected initResources(): void {
    try {
      const path = `${APP_FILES.data}/${APPLICATION_ID}.data.gresource`
      const resource = Gio.Resource.load(path)
      Gio.resources_register(resource)
    } catch (error) {
      console.warn(`[Application] Failed to register gresource: ${error}`)
    }
  }

  /** Load the stylesheet in a CssProvider and add it to the Gtk.StyleContext */
  protected initStyles() {
    const provider = new Gtk.CssProvider()
    provider.load_from_string(applicationStyle)
    const display = Gdk.Display.get_default()

    if (!display) {
      console.error('No display found')
      return
    }

    Gtk.StyleContext.add_provider_for_display(display, provider, Gtk.STYLE_PROVIDER_PRIORITY_APPLICATION)
  }

  private saveAll(): void {
    for (const window of this.get_windows()) if (window instanceof ApplicationWindow) window.saveOrTell()
  }

  /** Quit once nothing speaks against it any more; ends a shared session, so ask before and not after. `isWanted`: by the person here. */
  private async quitForGood(isWanted = true): Promise<void> {
    const windows = this.get_windows().filter((window) => window instanceof ApplicationWindow)
    await Promise.all(windows.map((window) => window.goodbye(isWanted)))
    this.quit()
  }

  initActions() {
    // Quit action
    const quitAction = new Gio.SimpleAction({ name: 'quit' })
    quitAction.connect('activate', (_action) => {
      log('quitAction activated')
      // A window that would lose something asks, and closes itself.
      if (this.get_windows().every((w) => !(w instanceof ApplicationWindow) || w.mayClose())) void this.quitForGood()
    })
    this.add_action(quitAction)
    this.set_accels_for_action('app.quit', ['<primary>q'])

    // About action
    const showAboutAction = new Gio.SimpleAction({ name: 'about' })
    showAboutAction.connect('activate', (_action) => {
      // Pass `null` as the release version until the metainfo has
      // proper <release> entries; libadwaita falls back to the latest
      // release block (or just the app metadata if there are none).
      const aboutDialog = Adw.AboutDialog.new_from_appdata(
        `${RESOURCES_PATH}/metainfo/${APPLICATION_ID}.metainfo.xml`,
        null,
      )
      aboutDialog.set_version(PACKAGE_VERSION)
      // CC0 asks for no credit; the
      // starter project ships Kenney's art, so we credit it anyway
      // (`docs/design/ui-redesign/TERRAIN.md` § 8.1).
      aboutDialog.set_artists(['Kenney Vleugels https://kenney.nl'])
      // The engine's built-in pixel font (SIL OFL 1.1; the full texts
      // install under share/licenses/<appId>/fusion-pixel/).
      aboutDialog.add_legal_section(
        'Fusion Pixel Font',
        'Copyright (c) 2022, TakWolf (https://github.com/TakWolf/fusion-pixel-font)',
        Gtk.License.CUSTOM,
        'This Font Software is licensed under the SIL Open Font License, Version 1.1. https://openfontlicense.org',
      )
      // The engine names itself here instead of on every opening of a map.
      aboutDialog.add_legal_section(
        'Excalibur.js',
        'Copyright (c) 2013, Erik Onarheim (https://excaliburjs.com)',
        Gtk.License.BSD,
        null,
      )
      discardWhenClosed(aboutDialog).present(this.get_active_window())
    })
    this.add_action(showAboutAction)

    const showPreferencesAction = new Gio.SimpleAction({ name: 'preferences' })
    showPreferencesAction.connect('activate', (_action) => {
      const preferencesDialog = new PreferencesDialog()
      preferencesDialog.setThemeService(this.themeService)
      preferencesDialog.setUiTierService(this.uiTierService)
      preferencesDialog.setEditorDefaults(this.editorDefaultsService)
      preferencesDialog.setAudioSettings(this.playerOptionsService)
      preferencesDialog.setCollabIdentity(this.collabIdentityService)
      preferencesDialog.setCoachMarks(this.coachMarksService, this.playerOptionsService)
      if (this.active_window instanceof ApplicationWindow) preferencesDialog.setPlayers(this.active_window.players)
      preferencesDialog.present(this.active_window)
    })
    this.add_action(showPreferencesAction)

    // Theme action — stateful radio (Auto / Light / Dark) surfaced in the
    // primary menu; state mirrors the persisted preference both ways.
    const themeAction = Gio.SimpleAction.new_stateful(
      'theme',
      GLib.VariantType.new('s'),
      GLib.Variant.new_string(this.themeService.theme),
    )
    themeAction.connect('activate', (_action, parameter) => {
      this.themeService.theme = coerceThemePreference(parameter?.unpack())
    })
    this.themeService.connect('notify::theme', () => {
      themeAction.set_state(GLib.Variant.new_string(this.themeService.theme))
    })
    this.add_action(themeAction)

    // Full view — a stateful boolean, so the primary menu renders it as a
    // check item and a driver reads it from ListActions. No `activate`
    // handler on purpose: GSimpleAction's default toggles a parameterless
    // boolean action through `change-state`, which is the one path every
    // switch (menu, Preferences, the "Show N more settings" row) takes.
    // State mirrors the persisted tier both ways, like `app.theme`.
    const fullViewAction = Gio.SimpleAction.new_stateful(
      'full-view',
      null,
      GLib.Variant.new_boolean(this.uiTierService.fullView),
    )
    fullViewAction.connect('change-state', (_action, value) => {
      this.uiTierService.fullView = value?.get_boolean() ?? false
    })
    this.uiTierService.connect('notify::full-view', () => {
      fullViewAction.set_state(GLib.Variant.new_boolean(this.uiTierService.fullView))
    })
    this.add_action(fullViewAction)
  }

  /**
   * The maker's own window, typed.
   *
   * `Gio.Application.active_window` is `Gtk.Window`, because that is all
   * `Adw.Application` promises — but this app only ever installs an
   * {@link ApplicationWindow} (see `vfunc_activate`). `control-dbus.service`
   * needs that narrower type to reach the Control methods, and since
   * `@girs` 5 typed the signals on it, the plain `as` downcast no longer
   * compiles. Narrowing HERE says where the fact comes from; a cast in
   * the reader would only say that it read.
   */
  get makerWindow(): ApplicationWindow | null {
    const window = this.active_window
    return window instanceof ApplicationWindow ? window : null
  }

  vfunc_activate() {
    let { active_window } = this

    if (!active_window)
      active_window = new ApplicationWindow(
        this,
        this.uiTierService,
        this.editorDefaultsService,
        this.collabIdentityService,
        this.coachMarksService,
        this._playerId,
        this.playerOptionsService,
      )

    active_window.present()
  }

  /**
   * Handle command-line activations — both the initial launch and
   * any subsequent invocation while the app's already running (the
   * single-instance contract under `Gio.ApplicationFlags
   * .HANDLES_COMMAND_LINE`).
   *
   * Scans argv for a `pixelrpg://join/<roomid>` URL via
   * {@link pickPixelrpgIntent}; if found, stashes it on the
   * Application + emits the `pixelrpg-intent` signal so any wired
   * UI surface (Welcome view's "Join session" entry, future
   * SessionService integration) can react. Always activates the
   * window afterwards so the user sees a focused maker either way.
   */
  vfunc_command_line(cmdline: Gio.ApplicationCommandLine): number {
    const argv = cmdline.get_arguments() ?? []
    const intent = pickPixelrpgIntent(argv)
    if (intent) {
      this.pendingIntent = intent
      this.emit('pixelrpg-intent', intent.kind, intent.roomId)
    }
    this.activate()
    return 0
  }

  /**
   * Atomically read + clear the pending intent. Call this from the
   * consumer (UI / SessionService) once you're ready to act on the
   * join; the intent is one-shot.
   */
  consumePendingIntent(): PixelrpgIntent | null {
    const intent = this.pendingIntent
    this.pendingIntent = null
    return intent
  }
}
