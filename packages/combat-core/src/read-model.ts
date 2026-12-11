import { compileExpr, fixedHitPower, strikeCoefficient } from './expr.js';
import type { Expr, ExprEnv, SkillDef, SkillEffect, SkillHook } from './types.js';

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
  private readonly expressions = new Map<string, ReturnType<typeof compileExpr>>();
  readonly action: EffectReadList;
  readonly preparation: EffectReadList;
  readonly success: EffectReadList;
  readonly resolution: EffectReadList;
  readonly targeting: SkillDef['targeting'];
  readonly prepareTargetCount: Expr | undefined;
  readonly hooks: readonly SkillHook[];
  readonly commandGroupSpell: SpellStrike | undefined;

  constructor(skill: SkillDef) {
    this.action = this.list(skill.effects);
    this.preparation = this.list(skill.preparation?.effects);
    this.success = this.list(skill.successEffects);
    this.resolution = this.list(skill.resolutionEffects);
    this.targeting = skill.targeting;
    this.prepareTargetCount = skill.preparation?.targetCount;
    this.hooks = skill.hooks ?? [];
    this.commandGroupSpell = commandGroupSpell(this.action.ordered);
  }

  list(effects: readonly SkillEffect[] = empty): EffectReadList {
    let group = this.lists.get(effects);
    if (!group) {
      group = new EffectReadList(effects);
      this.lists.set(effects, group);
    }
    return group;
  }

  number(expression: Expr | undefined, env: ExprEnv): number {
    if (typeof expression !== 'string') return expression ?? 0;
    let read = this.expressions.get(expression);
    if (!read) {
      read = compileExpr(expression);
      this.expressions.set(expression, read);
    }
    return read(env);
  }

  spellGroupParameters(hit: SpellStrike, env: ExprEnv) {
    return {
      coefficient: strikeCoefficient(hit.coeff, 0, env),
      power: this.number(hit.power, env),
      postSplashPower: this.number(hit.postSplashPower, env),
    };
  }

  fixedPower(hit: Extract<EffectOf<'strike'>, { kind: 'fixed' }>, env: ExprEnv) {
    return fixedHitPower(hit, env, (expression, scope) => this.number(expression, scope));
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
