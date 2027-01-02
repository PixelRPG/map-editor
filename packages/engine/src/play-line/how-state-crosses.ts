import type { Component } from 'excalibur'
import type * as components from '../components/index.ts'

/**
 * How what a component says gets to a device that looks on:
 * - `state`: with the places, twenty times a second; the newest counts;
 * - `whole`: once when it changes, and to whoever comes in or comes back;
 * - `record`: it is the save record, or follows from it;
 * - `files`: every device builds it from the files of the game;
 * - `self`: not at all. Each device has its own, or only the one that leads needs it.
 */
export type Crossing = 'state' | 'whole' | 'record' | 'files' | 'self'

export interface StateAnswer {
  readonly by: Crossing
  readonly because: string
}

type ComponentNames<M> = {
  [K in keyof M]: M[K] extends abstract new (...args: never[]) => Component ? K : never
}[keyof M]

const by =
  (way: Crossing) =>
  (because: string): StateAnswer => ({ by: way, because })
const state = by('state')
const whole = by('whole')
const files = by('files')
const self = by('self')

const EDITOR = self('of the editor')
const DEVICE = self('the hands on this device')
const DRAWN = self('what this device draws, from an event or from another state')
const DECIDING = self('only a system that decides reads it')
const SAVED_THERE = self('the game is saved on the device that leads')
const AUTHORED = files('as the author made it')

/**
 * How the state of a run crosses the line, with the reason: every component there is,
 * so a new one does not compile before somebody has decided. `what-crosses.ts` has the
 * same for events. The model is in `docs/concepts/collaboration-and-multiplayer.md` § What crosses.
 */
export const STATE: { readonly [C in ComponentNames<typeof components>]: StateAnswer } = {
  ActiveLayerComponent: EDITOR,
  ActiveObjectComponent: EDITOR,
  ActiveTerrainComponent: EDITOR,
  ActiveTileComponent: EDITOR,
  ActiveToolComponent: EDITOR,
  ActiveZoneComponent: EDITOR,
  BuilderAwayComponent: EDITOR,
  DragIntentComponent: EDITOR,
  EditorModeComponent: EDITOR,
  EditorViewModeComponent: EDITOR,
  HeldByHandComponent: EDITOR,
  MapCursorComponent: EDITOR,
  MapEditorComponent: EDITOR,
  NothingBeginsComponent: EDITOR,
  PendingArrivalPickComponent: EDITOR,
  PendingPlacementMoveComponent: EDITOR,
  PendingStopsComponent: EDITOR,
  PendingWayComponent: EDITOR,
  PointedPlacementComponent: EDITOR,
  RouteOverlayPoolComponent: EDITOR,
  SelectedPlacementsComponent: EDITOR,
  SelectionHighlightPoolComponent: EDITOR,
  UndoStackComponent: EDITOR,
  WalkPreviewComponent: EDITOR,
  WorldHeldComponent: EDITOR,

  MenuInputComponent: DEVICE,
  MenuHandComponent: DEVICE,
  MenuIntentComponent: DEVICE,
  MutedInputComponent: DEVICE,
  PauseControlComponent: DEVICE,
  PointerGestureSessionComponent: DEVICE,
  TapWalkComponent: DEVICE,
  TouchControlsComponent: DEVICE,
  TouchInputComponent: DEVICE,
  InputSourceComponent: self('what a player asks of a hero; somebody at another device tells it over `play/hands`'),

  BakedChunksComponent: DRAWN,
  BesideBodyComponent: DRAWN,
  CollisionRegionsComponent: DRAWN,
  DepthSortComponent: DRAWN,
  DrawnInFrontComponent: DRAWN,
  EnemyHeartsComponent: DRAWN,
  FigureLayersComponent: DRAWN,
  GainNewsComponent: DRAWN,
  GearLookComponent: DRAWN,
  GroundEffectComponent: DRAWN,
  HeadSignComponent: DRAWN,
  HeroMarkComponent: DRAWN,
  HitBlinkComponent: DRAWN,
  HudStateComponent: DRAWN,
  LungeComponent: DRAWN,
  PlayCameraComponent: DRAWN,
  PlayZoomLeftComponent: DRAWN,
  PlayerNewsComponent: DRAWN,
  PlaysElsewhereComponent: whole('who plays on another map'),
  SkipOfferComponent: DRAWN,
  SplashComponent: DRAWN,
  SwingArcComponent: DRAWN,
  TalkPlaceComponent: DRAWN,
  TaskNewsComponent: DRAWN,
  WayMarkComponent: DRAWN,
  LearnedComponent: self('which hints the players at this device still need'),
  CombatSessionComponent: self('each device has a clock of its own; the time that is left crosses, not the hour'),
  LooksOnComponent: self('says that this device looks on, and whose eyes it has'),
  PlayerNumberComponent: self('comes from the number that crosses with who is there'),
  LedBodyComponent: self('says that the place of a body comes from the device that leads'),
  PlayerSessionComponent: self('what a system of this device remembers of the last frame'),
  StatsSessionComponent: self('what a system of this device remembers of the last frame'),
  RuntimeModeComponent: self('a scene that looks on is always in a run'),
  MenuStateComponent: self('a page of this device; that the one who leads has one open is `PausedComponent`'),

  AutoDueComponent: DECIDING,
  RemovedFromMapComponent: DECIDING,
  EditWaitsComponent: self('each device waits until its own body of the thing is free'),
  ReturningThingsComponent: DECIDING,
  TakenAwayComponent: self('each device has the bodies it had itself'),
  DefeatListComponent: DECIDING,
  FriendFightComponent: DECIDING,
  HeroFightComponent: DECIDING,
  HostileRuntimeComponent: DECIDING,
  HeroNearComponent: DECIDING,
  LookingUpComponent: DECIDING,
  VisitBegunComponent: DECIDING,
  DoorTakenComponent: DECIDING,
  VisitGoesOnComponent: DECIDING,
  WaitedForComponent: DECIDING,
  ActionRunComponent: self(
    'what a list does is said by events, and that it holds the game up by `ControlLockComponent`',
  ),
  HomeTileComponent: self('where a body goes back to when the run ends, which nobody does who looks on'),
  SpawnOverrideComponent: self('where a hero begins; the places cross'),
  SaveCardsComponent: SAVED_THERE,
  SaveNewsComponent: SAVED_THERE,
  SaveSessionComponent: SAVED_THERE,
  KnockbackComponent: self('the place of a body shows how it is thrown back'),
  MoveRouteComponent: self('the place of a body shows how it is walked'),

  CarriableComponent: AUTHORED,
  LeftBehindComponent: DRAWN,
  ArmedComponent: self('follows from what a hero has in the hand, which crosses'),
  FliesComponent: DECIDING,
  SeesStarsComponent: DECIDING,
  AwayThingsComponent: DECIDING,
  CarriesComponent: state('what a hero has over the head, and whether there is room to throw it or to put it down'),
  CollisionComponent: AUTHORED,
  CustomDataComponent: AUTHORED,
  DialogueComponent: AUTHORED,
  EntityStatesComponent: AUTHORED,
  EventActionsComponent: AUTHORED,
  HostileComponent: AUTHORED,
  HurtboxComponent: AUTHORED,
  InnComponent: AUTHORED,
  InvulnerableComponent: AUTHORED,
  MovementComponent: AUTHORED,
  NpcRouteComponent: AUTHORED,
  OutfitComponent: AUTHORED,
  ScriptRefComponent: AUTHORED,
  ShopComponent: AUTHORED,
  SightComponent: AUTHORED,
  SpawnPointComponent: AUTHORED,
  SpriteRefComponent: AUTHORED,
  StatsComponent: AUTHORED,
  TeleportComponent: AUTHORED,
  ThrowTargetComponent: AUTHORED,
  TileMapPlaneComponent: AUTHORED,
  TriggerComponent: AUTHORED,
  WeaponComponent: AUTHORED,
  WontTalkComponent: AUTHORED,
  PlacementIdComponent: files('the name of a body; one that is dropped on the way says it when it comes'),
  ItemComponent: files('for one that is dropped on the way, item and tile come with the body'),

  GroupStepComponent: self('the edge of the picture on this screen; whoever only looks on is held by none'),

  GameSaveStateComponent: { by: 'record', because: 'it is the save record' },
  EquippedHandComponent: { by: 'record', because: 'what a player has in the hand' },
  WornGearComponent: { by: 'record', because: 'what a player wears' },
  CompanionComponent: { by: 'record', because: 'who comes along, and with whom' },

  TileTransformComponent: state('the place, and the tile a body holds for its next step'),
  PlayerActorComponent: state('where a hero looks and whether they walk'),
  FigureComponent: state('where somebody looks and whether they walk'),
  NpcWalkComponent: state('that somebody goes on foot, so that their steps are heard'),
  StatsRuntimeComponent: state('the hearts'),
  InvulnerableUntilComponent: state('how long a hero still blinks'),
  SitsOutComponent: state('how much longer a hero sits out, `leftMs`; what a device draws of it is all in that'),

  TraceComponent: whole('what lies on the floor of this map, which is in no save'),
  DroppedThingComponent: whole('what an enemy left behind or was in a broken thing, which is in no file'),
  PlayerComponent: whole('which heroes there are, and whose'),
  AskStateComponent: whole('the question that is open, for whoever comes in'),
  DialogueStateComponent: whole('the text that is open, for whoever comes in'),
  CameraFocusComponent: whole('what the camera looks at instead of the hero'),
  TurnComponent: whole('whose number stands on the box'),
  LedSkipComponent: self('what `View.skip` has said'),
  ControlLockComponent: whole('whether a scene is played, which takes the hints away'),
  GameOverStateComponent: whole('that it is over, for whoever comes in'),
  PausedComponent: whole('that whoever leads has paused, saves or has a menu open'),
  TriggerFiredComponent: whole('what goes off no more, so that nobody is told to press there'),
  TitleStateComponent: whole('that whoever leads is choosing a game'),
}
