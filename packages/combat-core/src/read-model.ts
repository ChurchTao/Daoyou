import { evalExpr, strikeCoefficient } from './expr.js';
import type { AttackOutcome, ExprEnv, SkillDef, SkillEffect, StrikeFacts, UnitId } from './types.js';

export function emptyAttackOutcome(): AttackOutcome {
  return { hitCount: 0, defeatCount: 0, primaryHit: false, primaryDefeated: false, primaryHpDamage: 0, hitTargetIds: [] };
}

/** Group facts consumed by after-attack effects, from live hits or observed estimates. */
export function recordAttackHits(outcome: AttackOutcome, targetId: UnitId, primary: boolean,
  damage?: Pick<NonNullable<StrikeFacts['targetDamage']>, 'defeated' | 'hpDamage'>, hitCount = 1): void {
  outcome.hitCount += hitCount;
  if (!outcome.hitTargetIds.includes(targetId)) outcome.hitTargetIds.push(targetId);
  if (damage?.defeated) outcome.defeatCount++;
  if (primary) {
    outcome.primaryHit = true;
    outcome.primaryDefeated ||= damage?.defeated === true;
    outcome.primaryHpDamage += damage?.hpDamage ?? 0;
  }
}

type EffectOf<K extends SkillEffect['type']> = Extract<SkillEffect, { type: K }>;
type SpellStrike = Extract<EffectOf<'strike'>, { kind: 'spell' }>;

const empty: readonly SkillEffect[] = Object.freeze([]);

/** An ordered effect list plus selectors over the same compiled list. */
class EffectReadList {
  private byType?: ReadonlyMap<SkillEffect['type'], readonly SkillEffect[]>;

  constructor(readonly ordered: readonly SkillEffect[]) {}

  all<K extends SkillEffect['type']>(type: K): readonly EffectOf<K>[] {
    if (!this.byType) {
      const index = new Map<SkillEffect['type'], SkillEffect[]>();
      for (const effect of this.ordered) {
        const matches = index.get(effect.type);
        if (matches) matches.push(effect);
        else index.set(effect.type, [effect]);
      }
      this.byType = index;
    }
    return (this.byType.get(type) ?? empty) as readonly EffectOf<K>[];
  }

  first<K extends SkillEffect['type']>(type: K, predicate?: (effect: EffectOf<K>) => boolean): EffectOf<K> | undefined {
    const entries = this.all(type);
    return predicate ? entries.find(predicate) : entries[0];
  }
}

/**
 * One read representation for the authored action phases and their child lists.
 * It holds no battle state and selects no targets or random outcomes.
 */
class SkillReadModel {
  private readonly lists = new WeakMap<readonly SkillEffect[], EffectReadList>();
  private repeatable?: boolean;

  constructor(private readonly skill: SkillDef) {}

  get action() { return this.list(this.skill.effects); }
  get preparation() { return this.list(this.skill.preparation?.effects); }
  get success() { return this.list(this.skill.successEffects); }
  get resolution() { return this.list(this.skill.resolutionEffects); }
  get targeting() { return this.skill.targeting; }
  get prepareTargetCount() { return this.skill.preparation?.targetCount; }
  get hooks() { return this.skill.hooks ?? []; }
  get commandGroupSpell() { return commandGroupSpell(this.skill.effects); }
  get repeatableSpell() {
    const effects = this.skill.effects;
    return this.repeatable ??= effects.length > 0 &&
      effects.every(effect => effect.type === 'strike' && effect.kind === 'spell' && !effect.targeting);
  }

  list(effects: readonly SkillEffect[] = empty): EffectReadList {
    let group = this.lists.get(effects);
    if (!group) {
      group = new EffectReadList(effects);
      this.lists.set(effects, group);
    }
    return group;
  }

  readonly number = evalExpr;

  spellGroupParameters(hit: SpellStrike, env: ExprEnv) {
    return {
      coefficient: strikeCoefficient(hit.coeff, 0, env),
      power: this.number(hit.power, env),
      postSplashPower: this.number(hit.postSplashPower, env),
    };
  }
}

function commandGroupSpell(effects: readonly SkillEffect[]): SpellStrike | undefined {
  if (effects.length !== 1) return undefined;
  const root = effects[0];
  if (root.when || root.targeting || root.expandTargets) return undefined;
  if (root.type === 'strike' && root.kind === 'spell') return root;
  if (root.type !== 'withTargets' || root.select || root.additional || root.perTarget ||
      root.fallback || root.beforeEffects || root.effects.length !== 1) return undefined;
  const hit = root.effects[0];
  return hit.type === 'strike' && hit.kind === 'spell' && !hit.when && !hit.targeting && !hit.expandTargets ? hit : undefined;
}

const compiled = new WeakMap<SkillDef, SkillReadModel | undefined>();

/** Called by the definition compiler after it owns an immutable snapshot. */
export function prepareSkillReadModel(skill: SkillDef): void {
  if (!compiled.has(skill)) compiled.set(skill, undefined);
}

/** Mutable definitions, such as an unfinished build, get a fresh read model. */
export function skillReadModel(skill: SkillDef): SkillReadModel {
  const existing = compiled.get(skill);
  if (existing) return existing;
  const model = new SkillReadModel(skill);
  if (compiled.has(skill)) compiled.set(skill, model);
  return model;
}
