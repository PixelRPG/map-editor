import { KnockbackComponent, LungeComponent, SitsOutComponent } from '../../components/index.ts'
import { withAbility } from '../../entity/abilities.ts'
import { withEnemyLevel } from '../../entity/enemy-level.ts'
import { hostileSpec } from '../../entity/specs/hostile.ts'
import { hurtboxSpec } from '../../entity/specs/hurtbox.ts'
import { invulnerableSpec } from '../../entity/specs/invulnerable.ts'
import { statsSpec } from '../../entity/specs/stats.ts'
import { weaponSpec } from '../../entity/specs/weapon.ts'
import { ATTACK_HINT_SLOT, AttackHintSystem } from '../../systems/attack-hint.system.ts'
import { DefeatSystem } from '../../systems/defeat.system.ts'
import { HostileAiSystem } from '../../systems/hostile-ai.system.ts'
import { EnemyHeartsSystem } from '../../systems/enemy-hearts.system.ts'
import { FightClockSystem } from '../../systems/fight-clock.system.ts'
import { FriendFightSystem } from '../../systems/friend-fight.system.ts'
import { HitEffectSystem } from '../../systems/hit-effect.system.ts'
import { LungeSystem } from '../../systems/lunge.system.ts'
import { KnockbackSystem } from '../../systems/knockback.system.ts'
import { MeleeAttackSystem } from '../../systems/melee-attack.system.ts'
import { SeenStarsSystem } from '../../systems/seen-stars.system.ts'
import { SittingOutSystem } from '../../systems/sitting-out.system.ts'
import { ThrownHitSystem } from '../../systems/thrown-hit.system.ts'
import type { GameSystemSpec } from '../game-system-spec.ts'
import { gearPictures } from '../gear-picture.ts'
import { N_ } from '../../utils/i18n.ts'

/**
 * `combat-action` — realtime fighting on the map itself:
 * swing a sword at what is in front of you, get pushed back when
 * something hits you, and lose hearts while it happens (`stats` shows them).
 *
 * **The first switchable game system**, and therefore the first proof the
 * frame carries weight beyond its base layer: everything below is a
 * registration, not a refactor. Turning it on adds four components to the
 * inspector, two templates to the New-object chooser and four ECS systems
 * to the scene; turning it off leaves every one of those components on
 * disk, inert and read-only.
 *
 * **What it reuses rather than duplicates** is the whole point of the
 * component model. Hit points are `stats`, the enemy's look is `visual`,
 * its speed is `movement`, its patrol is `npc-route`, its solidity is
 * `collision`, and its drop is `inventory`'s `item`. A second hp field
 * here would be the failure, so a hostile is an ordinary placement with
 * one more component on it — placed with the object brush, needing no map
 * data of its own.
 *
 * **System order is load-bearing.** `FightClockSystem` runs first
 * because every later system reads the clock it advances;
 * `KnockbackSystem` runs after both movement writers so its pushback
 * survives the velocity they set each tick.
 */
export const combatActionGameSystem: GameSystemSpec = {
  id: 'combat-action',
  editor: {
    label: N_('Fighting'),
    kidLabel: N_('Fighting enemies while you walk around'),
    icon: 'sword-symbolic',
  },
  // `stats` and `inventory` are base systems, so this is not what turns
  // them on — it says out loud what this system reads, keeps the "Also
  // turns on" row honest, and keeps the dependency true if either ever
  // stops being base.
  requires: ['stats', 'inventory'],
  provides: 'combat',
  components: [weaponSpec, hostileSpec, hurtboxSpec, invulnerableSpec],
  // Not an item's swing: a stick can be held without a fight.
  reads: {},
  templates: [
    {
      id: 'enemy',
      label: N_('Enemy'),
      icon: 'face-angry-symbolic',
      description: N_('A creature that chases the hero and hurts on contact.'),
      // It may be somebody's first fight.
      components: withEnemyLevel(
        [
          { type: 'visual', spriteSetId: '', spriteId: 0 },
          { type: 'movement' },
          // What the ability "Enemy" makes of anybody.
          ...withAbility([], hostileSpec, { hostile: hostileSpec, hurtbox: hurtboxSpec, stats: statsSpec }),
          { type: 'collision' },
          // Waiting to be filled: "When… › It is defeated".
          { type: 'trigger', on: 'defeated' },
          { type: 'actions', actions: [] },
        ],
        'easy',
      ),
    },
    {
      id: 'weapon',
      label: N_('Weapon'),
      icon: 'sword-symbolic',
      description: N_('A sword or tool to pick up. In the hand it makes your hero stronger.'),
      components: [
        { type: 'visual', spriteSetId: '', spriteId: 0 },
        { type: 'item', itemId: '', qty: 1 },
        { type: 'trigger', on: 'walk-onto' },
      ],
    },
  ],
  // Before `core`'s action: in a fight the thumb rests on the sword.
  touchButtons: [{ verb: 'attack', order: 0 }],
  // Above the action's word, which stays nearest the edge.
  hud: [{ id: ATTACK_HINT_SLOT, kind: 'prompt', icon: 'attack', anchor: 'bottom', order: 1 }],
  // A blow, somebody who is thrown back by one, and whoever waits to get up again.
  isInUse: ({ world }) =>
    world.entities.some((one) => one.has(LungeComponent) || one.has(KnockbackComponent) || one.has(SitsOutComponent)),
  runtime: (ctx) => [
    new FightClockSystem(),
    new MeleeAttackSystem(ctx.mapResource, ctx.events, ctx.localPlayerId),
    new ThrownHitSystem(ctx.events),
    new HostileAiSystem(ctx.mapResource, ctx.events),
    new FriendFightSystem(ctx.mapResource, ctx.events),
    new KnockbackSystem(ctx.mapResource, ctx.events),
    new DefeatSystem(
      ctx.mapResource,
      ctx.events,
      ctx.entityLibrary,
      ctx.componentRegistry,
      () => ctx.config.heroGetsUp === true,
    ),
    new SittingOutSystem(ctx.mapResource, ctx.events),
    new LungeSystem(ctx.mapResource, ctx.events, ctx.reducedMotion, ctx.localPlayerId, gearPictures(ctx).icon),
    new HitEffectSystem(ctx.mapResource, ctx.events, ctx.reducedMotion),
    new SeenStarsSystem(ctx.events, ctx.reducedMotion),
    new EnemyHeartsSystem(ctx.mapResource, ctx.events),
    new AttackHintSystem(ctx.mapResource, ctx.events, ctx.languages, ctx.locale, ctx.localPlayerId),
  ],
}
