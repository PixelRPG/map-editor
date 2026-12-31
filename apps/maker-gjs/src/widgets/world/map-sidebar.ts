import Adw from '@girs/adw-1'
import GLib from '@girs/glib-2.0'
import GObject from '@girs/gobject-2.0'
import Gtk from '@girs/gtk-4.0'
import type { GameProjectResource } from '@pixelrpg/engine'
import {
  buildMapContextMenu,
  type ComponentRefOptions,
  mapCaption,
  MapPreview,
  MiniMap,
  type MoodPickerRow,
  moodPickerRow,
  onMenuKey,
  PeerDots,
  type PeerMarker,
  previewTilePx,
  type SampleScene,
  type SampleTeleport,
  sceneTileSize,
  SignalScope,
  signalsOf,
  type SoundPickerRow,
  soundPickerRow,
  finishTyping,
  ProjectField,
  quietTip,
  searchField,
  usesFinger,
  sayGone,
} from '@pixelrpg/gjs'
import { findAmong } from '@pixelrpg/gjs/find-words'
import { gettext as _ } from 'gettext'

import { type KeptRow, KeptRows } from '../game/kept-rows.ts'
import { DeletedRow } from '../deleted-row.ts'
import { ListHead } from '../list-head.ts'
import Template from './map-sidebar.blp'
import {
  type MapDoorModel,
  type MapRowModel,
  mapDetails,
  mapRows,
  rowIndexOf,
  tileSizeText,
} from './map-sidebar.model.ts'

const ROW_THUMB_PX = 48

/** The sound bank and the preview calls the music row needs, read fresh on every use. */
export type MapSoundOptions = () => Pick<
  ComponentRefOptions,
  'sounds' | 'previewSound' | 'stopSound' | 'importSound' | 'recordSound'
>

export interface MapSidebarSignals extends Adw.Bin.SignalSignatures {
  'map-selected': (id: string) => void
  'map-opened': (id: string) => void
  'map-renamed': (id: string, name: string) => void
  /** The music row changed: a bank sound id, or `''` for no music. */
  'map-music-changed': (id: string, soundId: string) => void
  /** The mood row changed: a mood, or `''` for full light. */
  'map-mood-changed': (id: string, mood: string) => void
  /** A row's "⋯" opened: select that map without treating it as a pick. */
  'map-menu-requested': (id: string) => void
}

/**
 * A map's thumbnail — the project's real tiles where we have them, else
 * the same char-grid placeholder the cards use.
 *
 * `MiniMap` paints fixed-size squares and does not fit, so a large map
 * overflows its box by design; the bin clips it to a crisp top-left
 * corner rather than shrinking tiles below a pixel. `MapPreview` fits
 * the whole map on its own.
 */
export function mapThumbnail(scene: SampleScene, project: GameProjectResource | null, sizePx: number): Adw.Bin {
  const bin = new Adw.Bin({
    widthRequest: sizePx,
    heightRequest: sizePx,
    valign: Gtk.Align.CENTER,
    overflow: Gtk.Overflow.HIDDEN,
  })
  drawThumbnail(bin, scene, project, sizePx)
  return bin
}

/** Draw the map as it is now into a bin of {@link mapThumbnail}. */
function drawThumbnail(bin: Adw.Bin, scene: SampleScene, project: GameProjectResource | null, sizePx: number): void {
  if (project?.maps.get(scene.id)) {
    const preview = bin.child instanceof MapPreview ? bin.child : new MapPreview()
    if (bin.child !== preview) bin.child = preview
    void preview.setFromResource(project, scene.id)
    return
  }
  const { cols, rows } = sceneTileSize(scene)
  bin.child = new MiniMap({ rows: scene.rows, tilePx: previewTilePx(cols, rows, sizePx, sizePx) })
}

/**
 * Body of the World view's left sidebar: every map as a row, a "New map"
 * row, and the details of the selected map. Selection is shared with the
 * canvas by the owner — this widget only reports a pick and renders
 * whatever it is told is selected.
 */
export class MapSidebar extends Adw.Bin {
  declare _map_list: Gtk.ListBox
  declare _details_box: Gtk.Box
  declare _head_place: Adw.Bin
  declare _nothing_found: Gtk.Label
  declare _name_row: Adw.EntryRow
  declare _size_row: Adw.ActionRow
  declare _tile_size_row: Adw.ActionRow
  declare _things_row: Adw.ActionRow
  declare _details_group: Adw.PreferencesGroup
  private _music: SoundPickerRow | null = null
  private _mood: MoodPickerRow | null = null
  private _soundOptions: MapSoundOptions | null = null
  declare _doors_group: Adw.PreferencesGroup
  declare _open_row: Adw.ButtonRow
  declare _deleted_row: DeletedRow

  private signals = new SignalScope()
  private _scenes: readonly SampleScene[] = []
  private _teleports: readonly SampleTeleport[] = []
  private _project: GameProjectResource | null = null
  private _startMapId: string | null = null
  private _rows: MapRowModel[] = []
  private _selectedId: string | null = null
  private _fullView = false
  private _peers: ReadonlyMap<string, readonly PeerMarker[]> = new Map()
  private _dots = new Map<string, PeerDots>()
  private _doorRows: Adw.ActionRow[] = []
  /** The doors the rows were drawn from. */
  private _doorsShown = ''
  /** Kept: a friend's stroke must not close the menu of a row, or swallow a press on it. */
  private readonly _mapRows = new KeptRows<MapRowModel>(
    () => this._map_list,
    ({ id }) => id,
    (model) => this._buildRow(model),
  )
  /** Guards `row-selected` while {@link _syncSelection} writes it. */
  private _suppress = false

  static {
    GObject.registerClass(
      {
        GTypeName: 'PixelRpgMapSidebar',
        Template,
        InternalChildren: [
          'map_list',
          'details_box',
          'head_place',
          'nothing_found',
          'name_row',
          'size_row',
          'tile_size_row',
          'things_row',
          'details_group',
          'doors_group',
          'open_row',
          'deleted_row',
        ],
        Signals: {
          'map-selected': { param_types: [GObject.TYPE_STRING] },
          'map-opened': { param_types: [GObject.TYPE_STRING] },
          'map-renamed': { param_types: [GObject.TYPE_STRING, GObject.TYPE_STRING] },
          'map-music-changed': { param_types: [GObject.TYPE_STRING, GObject.TYPE_STRING] },
          'map-mood-changed': { param_types: [GObject.TYPE_STRING, GObject.TYPE_STRING] },
          'map-menu-requested': { param_types: [GObject.TYPE_STRING] },
        },
      },
      MapSidebar,
    )
  }

  declare connect: GObject.SignalMethods<this, MapSidebarSignals>['connect']
  declare connect_after: GObject.SignalMethods<this, MapSidebarSignals>['connect_after']
  declare emit: GObject.SignalMethods<this, MapSidebarSignals>['emit']

  private readonly _name: ProjectField
  /** The map the name row is about. */
  private _namedId: string | null = null
  private _namedAs = ''

  private readonly _searchEntry = searchField(() => this._map_list.get_row_at_index(0)?.grab_focus())
  /** The search and the order of the maps; the window gives it its memory. */
  readonly head = new ListHead(this._searchEntry, 'maps', () => this._showRows())
  /** Every map in the order chosen. {@link _rows} has the ones looked for first. */
  private _models: MapRowModel[] = []
  private _hits: readonly MapRowModel[] = []

  constructor() {
    super()
    this._head_place.set_child(this.head)
    const signals = signalsOf(this._searchEntry)
    signals.connect(this._searchEntry, 'search-changed', () => this._showRows())
    signals.connect(this._searchEntry, 'activate', () => {
      if (this._searchEntry.get_text().trim() && this._hits[0]) this.emit('map-opened', this._hits[0].id)
    })
    this._name = new ProjectField(this._name_row, {
      isName: true,
      write: (name) => {
        if (this._namedId) this.emit('map-renamed', this._namedId, name)
      },
    })
  }

  /** Store the name being typed; for a map that is gone by now, hand the words back. */
  private _finishName(): void {
    if (this._scenes.some(({ id }) => id === this._namedId)) finishTyping(this._name_row)
    else if (this._name.isTouched) sayGone(this, this._namedAs, this._name_row.get_text(), false)
  }

  /** The whole world changed (project load, map added, renamed, deleted). */
  setWorld(
    scenes: readonly SampleScene[],
    teleports: readonly SampleTeleport[],
    project: GameProjectResource | null,
    startMapId: string | null,
  ): void {
    this._scenes = scenes
    this._teleports = teleports
    this._project = project
    this._startMapId = startMapId
    if (!scenes.some(({ id }) => id === this._namedId)) this._finishName()
    this._rebuild()
  }

  /** Where something can be brought back; else nothing speaks of it. */
  showDeleted(pages: ReadonlySet<string>): void {
    this._deleted_row.showFor(pages)
  }

  /** Things are a Full-view fact, so the row captions change with the tier. */
  setFullView(fullView: boolean): void {
    if (this._fullView === fullView) return
    this._fullView = fullView
    this._tile_size_row.set_visible(fullView)
    this._rebuild()
  }

  setPeerMarkers(markers: ReadonlyMap<string, readonly PeerMarker[]>): void {
    this._peers = markers
    for (const [id, dots] of this._dots) dots.setPeers([...(markers.get(id) ?? [])])
  }

  /** Mirror the canvas selection; `null` clears it. */
  setSelected(id: string | null): void {
    // Words typed for the map shown until now are stored for that one.
    if (id !== this._selectedId) this._finishName()
    this._selectedId = id
    // Chosen on the canvas: it is to be seen, whatever was looked for.
    if (id && !this._hits.some((map) => map.id === id)) this._searchEntry.set_text('')
    this._syncSelection()
    this._refreshDetails()
  }

  private _rebuild(): void {
    this._models = mapRows(this._scenes, this._teleports, this._startMapId)
    for (const id of this._dots.keys()) if (rowIndexOf(this._models, id) < 0) this._dots.delete(id)
    this.head.lookAgain()
    this.head.count = this._models.length
    if (!this.head.visible) this._searchEntry.set_text('')
    this._showRows()
    this._refreshDetails()
  }

  /** The maps that fit what is looked for, the best first; the others are only hidden, an open menu stays. */
  private _showRows(): void {
    const models = this.head.sort(this._models)
    this._hits = findAmong(models.map(({ name }) => name))(this._searchEntry.get_text().trim()).map((i) => models[i])
    const found = new Set(this._hits)
    this._rows = [...this._hits, ...models.filter((model) => !found.has(model))]
    this._mapRows.show(this._rows)
    for (const model of this._rows) this._mapRows.widget(model.id)?.set_visible(found.has(model))
    this._map_list.set_visible(found.size > 0)
    this._nothing_found.set_visible(this._rows.length > 0 && found.size === 0)
    this._syncSelection()
  }

  private _buildRow(first: MapRowModel): KeptRow<MapRowModel> {
    const { id } = first
    const row = new Adw.ActionRow({
      // Map names are user data: a map called "Cliffs <of> Doom"
      // must read as itself, not vanish into a broken tag.
      useMarkup: false,
      activatable: true,
    })
    let thumbnail: Adw.Bin | null = null
    const star = new Gtk.Image({ iconName: 'starred-symbolic', tooltipText: _('The game starts on this map') })
    row.add_suffix(star)
    const dots = new PeerDots()
    dots.setPeers([...(this._peers.get(id) ?? [])])
    this._dots.set(id, dots)
    row.add_suffix(dots)
    const menu = new Gtk.MenuButton({
      iconName: 'view-more-symbolic',
      menuModel: buildMapContextMenu(),
      valign: Gtk.Align.CENTER,
      tooltipText: _('Map actions'),
      cssClasses: ['flat'],
    })
    quietTip(menu)
    // The verbs act on the selected map, so the row under the menu is
    // selected first.
    signalsOf(row).connect(menu, 'notify::active', () => {
      if (menu.active && this._selectedId !== id) this.emit('map-menu-requested', id)
    })
    row.add_suffix(menu)
    onMenuKey(row, () => menu.popup())
    let shown: MapRowModel | null = null
    const show = (model: MapRowModel) => {
      // A letter of the search changes no map, and drawing thirty of them takes its time.
      if (model === shown) return
      shown = model
      row.title = model.name
      row.subtitle = mapCaption(model.facts, { things: this._fullView })
      star.visible = model.isStart
      const scene = this._scenes.find((s) => s.id === id)
      if (!scene) return
      if (thumbnail) {
        drawThumbnail(thumbnail, scene, this._project, ROW_THUMB_PX)
        return
      }
      thumbnail = mapThumbnail(scene, this._project, ROW_THUMB_PX)
      row.add_prefix(thumbnail)
    }
    show(first)
    return { widget: row, show }
  }

  /** The list was opened over the world: a finger wants a map, and a focused search raises the keyboard over them. */
  opened(): void {
    if (usesFinger(this)) this._map_list.get_row_at_index(0)?.grab_focus()
  }

  private _syncSelection(): void {
    const index = rowIndexOf(this._rows, this._selectedId)
    const row = index >= 0 ? this._map_list.get_row_at_index(index) : null
    // Writing the selection re-emits `row-selected`.
    this._suppress = true
    if (row) this._map_list.select_row(row)
    else this._map_list.unselect_all()
    this._suppress = false
  }

  private _refreshDetails(): void {
    const details = mapDetails(this._scenes, this._teleports, this._selectedId, (id) => {
      const data = this._project?.maps.get(id)?.mapData
      return data ? { width: data.tileWidth, height: data.tileHeight } : null
    })
    this._details_box.set_visible(details !== null)
    if (!details) return
    if (details.id === this._namedId) this._name.show(details.name)
    else this._name.reset(details.name)
    this._namedId = details.id
    this._namedAs = details.name
    const { cols, rows, things } = details.facts
    this._size_row.set_subtitle(cols > 0 && rows > 0 ? `${cols} × ${rows}` : '–')
    const px = tileSizeText(details.tileSize)
    this._tile_size_row.set_subtitle(details.tileSize ? _('%s pixels').replace('%s', () => px) : px)
    this._things_row.set_subtitle(String(things))
    this._refreshMusicRow(details.id)
    this._refreshMoodRow(details.id)
    this._refreshDoors(details.doors)
  }

  private _refreshDoors(doors: readonly MapDoorModel[]): void {
    const shown = JSON.stringify(doors)
    if (shown === this._doorsShown) return
    this._doorsShown = shown
    for (const row of this._doorRows) this._doors_group.remove(row)
    this._doorRows = doors.map((door) => this._buildDoorRow(door))
    for (const row of this._doorRows) this._doors_group.add(row)
    this._doors_group.set_visible(doors.length > 0)
  }

  /** Re-read the music row after a change that did not come from it (Undo, a peer). */
  refreshMusic(mapId: string): void {
    if (this._selectedId === mapId) this._refreshMusicRow(mapId)
  }

  /** Re-read the mood row of the selected map after a change that did not come from it: its mood, or the game systems. */
  refreshMood(): void {
    if (this._selectedId) this._refreshMoodRow(this._selectedId)
  }

  /** Where the music row reads the sound bank and plays previews; read on every use. */
  set soundOptions(source: MapSoundOptions | null) {
    this._soundOptions = source
  }

  private _refreshMusicRow(mapId: string): void {
    const current = this._project?.maps.get(mapId)?.mapData?.music?.soundId ?? ''
    // `select` moves the row without telling `onPick`, so a pick that reaches here
    // through the store event never re-enters the row's own signal emission.
    this._musicRow().select(current)
  }

  private _musicRow(): SoundPickerRow {
    if (this._music) return this._music
    const options = () => this._soundOptions?.() ?? {}
    const refOptions: ComponentRefOptions = {
      get sounds() {
        return options().sounds
      },
      previewSound: (id) => options().previewSound?.(id),
      stopSound: () => options().stopSound?.(),
      importSound: async (kind, path) => (await options().importSound?.(kind, path)) ?? null,
      recordSound: async (kind, anchor) => (await options().recordSound?.(kind, anchor)) ?? null,
    }
    const picker = soundPickerRow(
      refOptions,
      'music',
      '',
      _('Music'),
      (soundId) => {
        if (this._selectedId) this.emit('map-music-changed', this._selectedId, soundId)
      },
      { none: _('None yet') },
    )
    picker.row.set_tooltip_text(_('Plays while this map is on screen'))
    this._addBeforeThings(picker.row)
    this._music = picker
    return picker
  }

  private _refreshMoodRow(mapId: string): void {
    this._mood ??= this._buildMoodRow()
    this._mood.select(this._project?.maps.get(mapId)?.mapData?.mood)
  }

  private _buildMoodRow(): MoodPickerRow {
    const picker = moodPickerRow({
      map: () => (this._project && this._selectedId ? { resource: this._project, mapId: this._selectedId } : null),
      ofZone: false,
      placeName: () => this._namedAs,
      onPick: (mood) => {
        if (this._selectedId) this.emit('map-mood-changed', this._selectedId, mood ?? '')
      },
    })
    this._addBeforeThings(picker.row)
    return picker
  }

  /** The group only appends, so a row goes in before "Things" by re-adding that one. */
  private _addBeforeThings(row: Gtk.Widget): void {
    this._details_group.remove(this._things_row)
    this._details_group.add(row)
    this._details_group.add(this._things_row)
  }

  private _buildDoorRow(door: MapDoorModel): Adw.ActionRow {
    let subtitle = _('Leads nowhere yet')
    if (door.otherSceneId !== null) {
      subtitle = (door.direction === 'out' ? _('Leads to %s') : _('Comes from %s')).replace(
        '%s',
        () => door.otherSceneName,
      )
    }
    const row = new Adw.ActionRow({
      title: door.label || _('Door'),
      subtitle,
      useMarkup: false,
      activatable: true,
      tooltipText: _('Go to the door'),
    })
    row.add_suffix(new Gtk.Image({ iconName: 'go-next-symbolic' }))
    row.connect('activated', () => {
      this.activate_action(
        'win.focus-placement',
        GLib.Variant.new_tuple([GLib.Variant.new_string(door.ownerMapId), GLib.Variant.new_string(door.placementId)]),
      )
    })
    return row
  }

  vfunc_map(): void {
    if (this.head.lookAgain()) this._showRows()
    super.vfunc_map()
    this.signals.connect(this._map_list, 'row-selected', (_l: Gtk.ListBox, row: Gtk.ListBoxRow | null) => {
      if (this._suppress || !row) return
      const id = this._rows[row.get_index()]?.id
      if (id && id !== this._selectedId) this.emit('map-selected', id)
    })
    // Enter or a double click; one click only chooses.
    this.signals.connect(this._map_list, 'row-activated', (_l: Gtk.ListBox, row: Gtk.ListBoxRow) => {
      const id = this._rows[row.get_index()]?.id
      if (id) this.emit('map-opened', id)
    })
    this.signals.connect(this._open_row, 'activated', () => {
      if (this._selectedId) this.emit('map-opened', this._selectedId)
    })
  }

  vfunc_unmap(): void {
    // While somebody still listens.
    finishTyping(this)
    this.signals.disconnectAll()
    super.vfunc_unmap()
  }
}

GObject.type_ensure(DeletedRow.$gtype)
GObject.type_ensure(MapSidebar.$gtype)
