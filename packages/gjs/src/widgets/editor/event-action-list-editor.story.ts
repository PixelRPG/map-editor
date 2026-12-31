import GObject from '@girs/gobject-2.0'
import { ControlType, type StoryArgs, type StoryMeta, type StoryModule, StoryWidget } from '@gjsify/storybook'
import type { ActionData, ComponentData } from '@pixelrpg/engine'
import { EventActionListEditor } from './event-action-list-editor'

const SAMPLE_ACTIONS: Record<string, ActionData[]> = {
  chest: [
    { id: 'give-item-1', type: 'give-item', itemId: 'potion', qty: 2 },
    { id: 'set-flag-1', type: 'set-flag', flag: 'chest-opened', value: true },
    { id: 'play-sfx-1', type: 'play-sfx', sound: 'chime' },
  ],
  sign: [{ id: 'show-text-1', type: 'show-text', text: 'Welcome to the village.', speaker: 'Sign' }],
  door: [{ id: 'teleport-1', type: 'teleport', targetMapId: 'cave', targetTileX: 4, targetTileY: 9, facing: 'down' }],
  ask: [
    {
      id: 'ask-1',
      type: 'ask',
      prompt: 'Want to rest?',
      options: [
        {
          id: 'ask-1-opt-1',
          label: 'Yes',
          actions: [{ id: 'set-flag-1', type: 'set-flag', flag: 'rested', value: true }],
        },
        { id: 'ask-1-opt-2', label: 'No', actions: [] },
      ],
      cancelOptionId: 'ask-1-opt-2',
    },
  ],
  blocks: [
    {
      id: 'if-1',
      type: 'if',
      condition: { type: 'flag-is', flag: 'gate', equals: true },
      // biome-ignore lint/suspicious/noThenProperty: the authored JSON key of an `if` block.
      then: [{ id: 'wait-1', type: 'wait', ms: 500 }],
    },
    { id: 'repeat-1', type: 'repeat', times: 3, actions: [] },
    { id: 'call-routine-1', type: 'call-routine', routineId: 'greeting' },
    { id: 'camera-look-at-1', type: 'camera-look-at', target: 'placement', targetPlacementId: 'chest-1' },
    {
      id: 'move-route-1',
      type: 'move-route',
      target: 'this',
      steps: [
        { kind: 'walk', dir: 'left', tiles: 2 },
        { kind: 'face', dir: 'down' },
      ],
    },
    { id: 'stop-1', type: 'stop' },
  ],
  empty: [],
  // Picked, not chosen, removed, and a call a run would skip.
  routines: [
    { id: 'call-routine-1', type: 'call-routine', routineId: 'greeting' },
    { id: 'call-routine-2', type: 'call-routine', routineId: '' },
    { id: 'call-routine-3', type: 'call-routine', routineId: 'gone' },
    { id: 'call-routine-4', type: 'call-routine', routineId: 'goodbye' },
  ],
  // A thing, a place, the player, a removed thing, and timings from a file.
  looks: [
    { id: 'look-1', type: 'camera-look-at', target: 'placement', targetPlacementId: 'chest-1', easeMs: 700 },
    { id: 'look-2', type: 'camera-look-at', target: 'tile', tileX: 4, tileY: 9 },
    { id: 'look-3', type: 'camera-look-at', target: 'player', easeMs: 0, holdMs: 1200 },
    { id: 'look-4', type: 'camera-look-at', target: 'placement', targetPlacementId: 'gone' },
  ],
  // Who walks: this thing, the player, another one, one that was removed.
  walks: [
    {
      id: 'walk-1',
      type: 'move-route',
      target: 'this',
      steps: [
        { kind: 'walk', dir: 'up', tiles: 2 },
        { kind: 'walk', dir: 'left', tiles: 1 },
        { kind: 'face', dir: 'down' },
        { kind: 'pause', ms: 600 },
      ],
    },
    { id: 'walk-2', type: 'move-route', target: 'player', steps: [], wait: false },
    { id: 'walk-3', type: 'move-route', target: 'placement', targetPlacementId: 'chest-1', steps: [] },
    { id: 'walk-4', type: 'move-route', target: 'placement', targetPlacementId: 'gone', steps: [], throughWalls: true },
  ],
  // Who comes along: this thing, another one, one that cannot walk, and home again.
  friends: [
    { id: 'friend-1', type: 'friend-join', target: 'this' },
    { id: 'friend-2', type: 'friend-join', target: 'placement', targetPlacementId: 'chest-1' },
    { id: 'friend-3', type: 'friend-join', target: 'placement', targetPlacementId: 'gone' },
    { id: 'friend-4', type: 'friend-leave' },
    { id: 'friend-5', type: 'friend-leave', target: 'person', entityId: 'gone' },
  ],
  // Who is gone after it: this thing, another one, one nobody picked yet, one that was removed.
  gone: [
    { id: 'away-1', type: 'go-away', target: 'this' },
    { id: 'away-2', type: 'go-away', target: 'placement', targetPlacementId: 'chest-1' },
    { id: 'away-3', type: 'go-away', target: 'placement', targetPlacementId: '' },
    { id: 'away-4', type: 'go-away', target: 'placement', targetPlacementId: 'gone' },
  ],
  // What is over a head: one every game has, one over another thing, a picture of the game and none picked yet.
  signs: [
    { id: 'sign-1', type: 'show-sign', target: 'this', sign: 'heart' },
    { id: 'sign-2', type: 'show-sign', target: 'placement', targetPlacementId: 'chest-1', sign: 'bubble' },
    { id: 'sign-3', type: 'show-sign', target: 'player', sign: 'own', spriteSetId: 'gone', spriteId: 3 },
    { id: 'sign-4', type: 'show-sign', target: 'placement', targetPlacementId: 'gone', sign: 'own' },
  ],
  // What somebody leaves on the floor: a picture that is gone, and none picked yet.
  traces: [
    { id: 'trace-1', type: 'leave-trace', spriteSetId: 'gone', spriteId: 3, tiles: 8 },
    { id: 'trace-2', type: 'leave-trace', tiles: 1 },
  ],
  // What plays and what light there is: chosen, none, the map's own, and nothing picked yet.
  mood: [
    { id: 'music-1', type: 'change-music', to: 'sound', soundId: 'forest' },
    { id: 'music-2', type: 'change-music', to: 'silence' },
    { id: 'music-3', type: 'change-music', to: 'map' },
    { id: 'music-4', type: 'change-music', to: 'sound', soundId: '' },
    { id: 'mood-1', type: 'change-mood', mood: 'night' },
    { id: 'mood-2', type: 'change-mood', mood: 'map' },
  ],
  // The end with a step behind it that never runs.
  ending: [
    { id: 'show-text-1', type: 'show-text', text: 'You did it!' },
    { id: 'end-game-1', type: 'end-game', text: 'Thank you for playing' },
    { id: 'wait-1', type: 'wait', ms: 500 },
  ],
  // Three pages deep: If → Then → Repeat → Each time → Ask → the answer.
  deep: [
    {
      id: 'if-1',
      type: 'if',
      condition: { type: 'flag-is', flag: 'gate', equals: true },
      // biome-ignore lint/suspicious/noThenProperty: the authored JSON key of an `if` block.
      then: [
        {
          id: 'repeat-1',
          type: 'repeat',
          times: 3,
          actions: [
            {
              id: 'ask-1',
              type: 'ask',
              prompt: 'Knock again?',
              options: [
                { id: 'ask-1-opt-1', label: 'Yes', actions: [] },
                { id: 'ask-1-opt-2', label: 'No', actions: [] },
              ],
            },
          ],
        },
      ],
    },
  ],
}

/** Showcase for the friendly per-action event editor. */
export class EventActionListEditorStory extends StoryWidget {
  private _editor: EventActionListEditor | null = null

  static {
    GObject.registerClass({ GTypeName: 'EventActionListEditorStory' }, EventActionListEditorStory)
  }

  constructor(story = 'Default', sample = 'chest') {
    super({
      story,
      args: { sample },
      meta: EventActionListEditorStory.getMetadata(),
    })
  }

  static getMetadata(): StoryMeta {
    return {
      title: 'Editor/Event Action List Editor',
      description:
        'Friendly editor for an entity’s ordered actions list (the event body). Each action is an expander row with inline fields, reordered with up/down and removed with the trash button; "Add action" appends a default of the chosen type. Emits the whole { type:"actions", actions } ComponentData as JSON on every change — the drop-in for the raw JSON field in the Objects detail.',
      component: EventActionListEditor.$gtype,
      controls: [
        {
          name: 'sample',
          label: 'Sample event',
          type: ControlType.SELECT,
          options: [
            { value: 'chest', label: 'Chest (give-item + set-flag + play-sfx)' },
            { value: 'sign', label: 'Sign (show-text)' },
            { value: 'door', label: 'Door (teleport)' },
            { value: 'ask', label: 'Question (ask with two answers)' },
            { value: 'blocks', label: 'Blocks (if + repeat + routine + stop)' },
            { value: 'deep', label: 'Three deep (open If, Repeat, Ask)' },
            { value: 'gone', label: 'Somebody goes away' },
            { value: 'traces', label: 'Leave a trace (picture, none picked)' },
            { value: 'signs', label: 'Over a head (heart, bubble, own picture, none picked)' },
            { value: 'ending', label: 'Ending (with a step behind it)' },
            { value: 'empty', label: 'Empty (no actions)' },
            { value: 'routines', label: 'Routines (picked, none, removed, runs itself)' },
            { value: 'looks', label: 'Camera (thing, place, player, removed thing)' },
            { value: 'friends', label: 'Friends (come along and go home)' },
            { value: 'walks', label: 'Walks (open “The way” for the steps page)' },
          ],
        },
      ],
    }
  }

  initialize(): void {
    this._editor = new EventActionListEditor()
    this._editor.setRefOptions({
      maps: [
        { value: 'cave', label: 'Cave' },
        { value: 'overworld', label: 'Overworld' },
      ],
      flags: [{ value: 'gate', label: 'Gate open', kind: 'yes-no' }],
      routines: [
        { value: 'greeting', label: 'Greeting', runs: ['greeting'] },
        { value: 'goodbye', label: 'Say goodbye', runs: ['goodbye', 'host'] },
        { value: 'room', label: 'Offer a room', runs: ['room'] },
      ],
      createRoutine: () => null,
      placements: [
        { value: 'chest-1', label: 'Chest', mapId: 'overworld', mapName: 'Overworld', tileX: 3, tileY: 5 },
        { value: 'chest-2', label: 'Chest', mapId: 'overworld', mapName: 'Overworld', tileX: 9, tileY: 2 },
        { value: 'lamp-1', label: 'Lamp', mapId: 'cave', mapName: 'Cave', tileX: 1, tileY: 1 },
      ],
      currentMap: { id: 'overworld', columns: 40, rows: 30 },
    })
    this._editor.setRoutineId('host')
    this._editor.setRemovable(true)
    this._editor.setOwnerName('Sign')
    this._applySample()
    this.addContent(this._editor)
  }

  updateArgs(_args: StoryArgs): void {
    this._applySample()
  }

  private _applySample(): void {
    if (!this._editor) return
    const key = typeof this.args.sample === 'string' ? this.args.sample : 'chest'
    const actions = SAMPLE_ACTIONS[key] ?? SAMPLE_ACTIONS.chest
    this._editor.setData({ type: 'actions', actions } satisfies ComponentData)
  }
}

GObject.type_ensure(EventActionListEditorStory.$gtype)

/** The same editor on a list three blocks deep: breadcrumb, answer titles and empty bodies. */
export class EventActionListEditorDeepStory extends EventActionListEditorStory {
  static {
    GObject.registerClass({ GTypeName: 'EventActionListEditorDeepStory' }, EventActionListEditorDeepStory)
  }

  constructor() {
    super('Three deep', 'deep')
  }
}

GObject.type_ensure(EventActionListEditorDeepStory.$gtype)

/** The "Play a scene" card in each of its states; a tap on its routine row opens the picker. */
export class EventActionListEditorRoutinesStory extends EventActionListEditorStory {
  static {
    GObject.registerClass({ GTypeName: 'EventActionListEditorRoutinesStory' }, EventActionListEditorRoutinesStory)
  }

  constructor() {
    super('Scenes', 'routines')
  }
}

GObject.type_ensure(EventActionListEditorRoutinesStory.$gtype)

/** The "Look at something" card for each kind of target; a tap on a thing row opens the picker. */
export class EventActionListEditorLooksStory extends EventActionListEditorStory {
  static {
    GObject.registerClass({ GTypeName: 'EventActionListEditorLooksStory' }, EventActionListEditorLooksStory)
  }

  constructor() {
    super('Camera', 'looks')
  }
}

GObject.type_ensure(EventActionListEditorLooksStory.$gtype)

/** The "Make someone walk" card for each walker; "The way" opens the steps page. */
export class EventActionListEditorWalksStory extends EventActionListEditorStory {
  static {
    GObject.registerClass({ GTypeName: 'EventActionListEditorWalksStory' }, EventActionListEditorWalksStory)
  }

  constructor() {
    super('Walks', 'walks')
  }
}

GObject.type_ensure(EventActionListEditorWalksStory.$gtype)

export const EventActionListEditorStories: StoryModule = {
  stories: [
    EventActionListEditorStory,
    EventActionListEditorDeepStory,
    EventActionListEditorRoutinesStory,
    EventActionListEditorLooksStory,
    EventActionListEditorWalksStory,
  ],
}
