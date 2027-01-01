import { actionsSpec } from '../../entity/specs/actions.ts'
import { collisionSpec } from '../../entity/specs/collision.ts'
import { customDataSpec } from '../../entity/specs/custom-data.ts'
import { dialogueSpec } from '../../entity/specs/dialogue.ts'
import { movementSpec } from '../../entity/specs/movement.ts'
import { npcRouteSpec } from '../../entity/specs/npc-route.ts'
import { presenceSpec } from '../../entity/specs/presence.ts'
import { scriptSpec } from '../../entity/specs/script.ts'
import { spawnPointSpec } from '../../entity/specs/spawn-point.ts'
import { teleportSpec } from '../../entity/specs/teleport.ts'
import { triggerSpec } from '../../entity/specs/trigger.ts'
import { visualSpec } from '../../entity/specs/visual.ts'
import { ACTION_PROMPT_SLOT, ActionPromptSystem } from '../../systems/action-prompt.system.ts'
import { CollisionRegionSystem } from '../../systems/collision-region.system.ts'
import { DepthSortSystem } from '../../systems/depth-sort.system.ts'
import { AskSystem } from '../../systems/ask.system.ts'
import { DialogueSystem } from '../../systems/dialogue.system.ts'
import { EventActionSystem } from '../../systems/event-action.system.ts'
import { FigureLayersSystem } from '../../systems/figure-layers.system.ts'
import { FlagSystem } from '../../systems/flag.system.ts'
import { LeftThingsSystem } from '../../systems/left-things.system.ts'
import { GatherHeroesSystem } from '../../systems/gather-heroes.system.ts'
import { HudSystem } from '../../systems/hud.system.ts'
import { HeadSignSystem } from '../../systems/head-sign.system.ts'
import { LeaveTraceSystem } from '../../systems/leave-trace.system.ts'
import { TraceSystem } from '../../systems/trace.system.ts'
import { HeroMarkSystem } from '../../systems/hero-mark.system.ts'
import { InputSystem } from '../../systems/input.system.ts'
import { LookUpSystem } from '../../systems/look-up.system.ts'
import { MoveRouteSystem } from '../../systems/move-route.system.ts'
import { NpcMovementSystem } from '../../systems/npc-movement.system.ts'
import { PlayerSystem } from '../../systems/player.system.ts'
import { PresenceSystem } from '../../systems/presence.system.ts'
import { RunPauseSystem } from '../../systems/run-pause.system.ts'
import { SeatedHeroesSystem } from '../../systems/seated-heroes.system.ts'
import { SkipControlSystem } from '../../systems/skip-control.system.ts'
import { SolidThingSystem } from '../../systems/solid-thing.system.ts'
import { StateSystem } from '../../systems/state.system.ts'
import { StillBusySystem } from '../../systems/still-busy.system.ts'
import { TalkFrontSystem } from '../../systems/talk-front.system.ts'
import { LineHandsSystem } from '../../systems/line-hands.system.ts'
import { LineStepSystem } from '../../systems/line-step.system.ts'
import { WaitingEditsSystem } from '../../systems/waiting-edits.system.ts'
import { TapWalkSystem } from '../../systems/tap-walk.system.ts'
import { TeleportSystem } from '../../systems/teleport.system.ts'
import { TouchControlSystem } from '../../systems/touch-control.system.ts'
import { TriggerSystem } from '../../systems/trigger.system.ts'
import { WalkHintSystem } from '../../systems/walk-hint.system.ts'
import { WalkOnTileSystem } from '../../systems/walk-on-tile.system.ts'
import { GATHER_SLOT } from '../../services/gather-words.ts'
import { MAX_SEATS } from '../../utils/seats.ts'
import { WALK_HINT_SLOT } from '../../services/walk-hint.ts'
import type { GameSystemSpec } from '../game-system-spec.ts'
import { N_ } from '../../utils/i18n.ts'

/**
 * `core` — what every game has: something that looks like something,
 * moves, blocks, triggers, talks, teleports and runs an action list, plus
 * the flag store those actions write into.
 *
 * Base (no switch): a project without it is not a game. It is a game
 * system all the same, because every component needs an owner — that is
 * what lets `BUILT_IN_COMPONENT_SPECS` be derived instead of hand-listed.
 *
 * `runtime` contributes the GAMEPLAY systems only. The editor's own
 * systems (pointer gestures, camera, the tile editor, selection
 * highlighting, placement spawning) stay in `MapScene`: they are the
 * editor's infrastructure, present whatever the project switched on, and
 * nothing about them is a rule of the game.
 */
export const coreGameSystem: GameSystemSpec = {
  id: 'core',
  editor: {
    label: N_('Core'),
    kidLabel: N_('The basics every game has'),
    icon: 'applications-system-symbolic',
    base: true,
  },
  components: [
    visualSpec,
    presenceSpec,
    movementSpec,
    collisionSpec,
    triggerSpec,
    teleportSpec,
    dialogueSpec,
    npcRouteSpec,
    spawnPointSpec,
    customDataSpec,
    scriptSpec,
    actionsSpec,
  ],
  reads: {
    actions: [
      'show-text',
      'ask',
      'set-flag',
      'change-counter',
      'teleport',
      'wait',
      'show-sign',
      'leave-trace',
      'camera-look-at',
      'move-route',
      'go-away',
      'if',
      'repeat',
      'stop',
      'call-routine',
    ],
  },
  touchButtons: [{ verb: 'action', order: 10 }],
  hud: [
    {
      id: ACTION_PROMPT_SLOT,
      kind: 'prompt',
      icon: 'action',
      anchor: 'bottom',
      order: 0,
      near: true,
      copies: MAX_SEATS,
    },
    { id: WALK_HINT_SLOT, kind: 'line', anchor: 'bottom', order: 2 },
    { id: GATHER_SLOT, kind: 'line', news: true, anchor: 'top', order: 14, forSeveral: true },
  ],
  runtime: (ctx) => [
    // Resolves states and rebuilds what they overlay BEFORE the collision
    // systems of the same frame read it (equal priority: insertion order).
    new StateSystem(ctx.mapResource, ctx.componentRegistry, ctx.events),
    // Right after it, for the same reason: who is gone holds no tile in this frame.
    new PresenceSystem(ctx),
    // Solid-tile colliders only around active bodies (design § P4).
    new CollisionRegionSystem(),
    // Placed things carrying `collision` mark their tile solid for the run.
    new SolidThingSystem(ctx.mapResource, ctx.events),
    // Before InputSystem, which merges what the thumbs do with the keyboard.
    new TouchControlSystem(ctx.touchButtons, ctx.languages, ctx.locale, ctx.events, () => {
      const { tileWidth: width, tileHeight: height } = ctx.mapResource.mapData
      return { width, height }
    }),
    // Before anything moves, so whoever is walked over a line goes as far as they went.
    new LineStepSystem(),
    new WaitingEditsSystem(ctx.mapResource),
    // InputSystem BEFORE PlayerSystem (insertion order = tick order at
    // equal priority): the player consumes the intent the same frame.
    new InputSystem(ctx.localPlayerId, ctx.events),
    // Right after it: it goes on where a finger pointed while no device says anything else.
    new TapWalkSystem(ctx.mapResource, ctx.events, ctx.reducedMotion, ctx.localPlayerId),
    // After both, which know of this device alone: who plays over a line.
    new LineHandsSystem(),
    // Soon after it, before Skip and the question use up the same Escape.
    new RunPauseSystem(ctx.events),
    // Before everyone who moves actors by themselves: they yield to a route,
    // and take over in the frame it ends.
    new MoveRouteSystem(ctx.mapResource, ctx.events),
    new PlayerSystem(
      ctx.mapResource,
      ctx.events,
      () => ctx.heroFigure?.(1) ?? {},
      ctx.entityLibrary,
      ctx.componentRegistry,
      ctx.localPlayerId,
      ctx.reducedMotion,
      ctx.doorsHere,
    ),
    // Before the next one: whoever is back has their gear on when their hero comes.
    new LeftThingsSystem(ctx.events, ctx.items, ctx.localPlayerId),
    // The others stand beside the hero `PlayerSystem` has brought.
    new SeatedHeroesSystem(ctx),
    // After both, which say who plays and hold them in the picture.
    new GatherHeroesSystem(ctx),
    // People walk on arrival-driven decisions; after the hero so it reads his tile.
    new NpcMovementSystem(ctx.mapResource, ctx.events),
    // After who moves them, so they look from where they stand. Before the sequencer, whose list may turn them again.
    new LookUpSystem(ctx.mapResource, ctx.events),
    new DepthSortSystem(ctx.mapResource),
    // Here and not beside those who use it: a figure has one place to draw from, whatever is switched on.
    new FigureLayersSystem(),
    // Before the triggers: whoever steps out of the flour leaves the first trace on the tile after it.
    new LeaveTraceSystem(ctx.events, ctx.mapResource),
    new TriggerSystem(ctx.events, ctx.mapResource),
    new EventActionSystem(
      ctx.events,
      ctx.languages,
      ctx.locale,
      ctx.localPlayerId,
      ctx.items,
      () => ctx.routines ?? [],
      () => ctx.mapResource.mapData,
      ctx,
    ),
    // After the sequencer: a door with a list waits for it.
    new TeleportSystem(ctx.events),
    // Before the text box, which takes the press.
    new StillBusySystem(ctx.languages, ctx.locale),
    // Opens the text box a `show-text` step asks for and closes the step.
    new DialogueSystem(ctx.events, undefined, ctx.entityLibrary, ctx.languages, ctx.locale),
    new TalkFrontSystem(ctx.entityLibrary),
    // The rows of an `ask` step; its prompt rides the box above.
    new AskSystem(ctx.events, ctx.languages, ctx.locale),
    // After the three above: it offers to skip what they show this frame.
    new SkipControlSystem(ctx.events, ctx.languages, ctx.locale),
    // After whatever opens a text: it waits while the player reads.
    new WalkHintSystem(ctx.events, ctx.languages, ctx.locale, ctx.localPlayerId),
    // FlagSystem writes the store `set-flag` actions target; StateSystem
    // (first in this list) reads it back. They share the session component
    // rather than an event, so no ordering agreement is needed between them.
    new FlagSystem(ctx.events, ctx.flags),
    new WalkOnTileSystem(ctx.mapResource, ctx.events),
    new TraceSystem(ctx),
    // Lower priority like the drawer after it, so it names what this frame left in reach.
    new ActionPromptSystem(ctx.events, ctx.languages, ctx.locale, ctx.mapIds, ctx.localPlayerId, ctx.mapResource),
    // Here because any system may declare a slot and `core` is the one that is
    // always on. Its priority runs it after all of them.
    new HudSystem(ctx.hudSlots, ctx.hud, ctx.localPlayerId),
    // Before the marks, which make room for it.
    new HeadSignSystem(ctx),
    // After it: a mark over a head makes room for what the slots show in this frame.
    new HeroMarkSystem(ctx),
  ],
}
