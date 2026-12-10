import { type AudioSettings, AudioService, type SoundEntry, soundUrlResolver } from '@pixelrpg/engine'

/** What the preview needs from the open project. */
export interface SoundPreviewSource {
  sounds(): readonly SoundEntry[]
  /** Absolute path of a project-relative file, or `undefined` without a project. */
  resolvePath(path: string): string | undefined
  /** The person's volume and mute wishes; absent = the engine's defaults. */
  settings?(): AudioSettings | undefined
}

/**
 * Plays a sound of the bank for the pickers. The engine is silent in the
 * editor, so this owns a small {@link AudioService} of its own, rebuilt
 * whenever the bank changes. Nothing here touches the engine's service.
 */
export class SoundPreview {
  private _service: AudioService | null = null
  private _key = ''
  private _token = 0

  constructor(private readonly _source: SoundPreviewSource) {}

  play(id: string): void {
    const entry = this._source.sounds().find((s) => s.id === id)
    if (!entry) return
    const token = ++this._token
    void this._ensure().then((service) => {
      if (!service || token !== this._token) return
      service.stop()
      service.stopMusic(0)
      if (entry.kind === 'music') service.startMusic(entry, undefined, 0)
      else service.play(entry)
    })
  }

  stop(): void {
    this._token++
    this._service?.stop()
    this._service?.stopMusic(0)
  }

  dispose(): void {
    this._token++
    this._service?.dispose()
    this._service = null
    this._key = ''
  }

  private async _ensure(): Promise<AudioService | null> {
    if (typeof AudioContext === 'undefined') return null
    // Loaded here, not at the top: constants.ts needs Gio, which the node test bundle does not have.
    const { PREFIX } = await import('../constants.ts')
    const sounds = this._source.sounds()
    const key = JSON.stringify(sounds)
    if (this._service && key === this._key) return this._service
    this._service?.dispose()
    const service = new AudioService(
      sounds,
      soundUrlResolver(`${PREFIX}/../../packages/engine`, (path) => this._source.resolvePath(path)),
      this._source.settings?.(),
    )
    this._service = service
    this._key = key
    await service.load()
    return service
  }
}
