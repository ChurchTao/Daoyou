import { ATTR_NAMES } from '@daoyou/combat-core/constants';
import { freezeDefinition } from '@daoyou/combat-core/definitions';
import { SkillTag, TargetSide } from '@daoyou/combat-core/enums';
import { ManualConditionShape, type ManualMechanism } from '@daoyou/game-domain/manuals/authoring';
import { z } from 'zod';
import { DaoyouRule } from '../combat/tuning.js';
import { bindCombatParameters, loadCombatDefinitions, validateCombatContent } from '../sects/asset-combat.js';
import { combatCondition } from '../sects/combat-effect-shapes.js';
import { manualPassiveId } from './content.js';
import data from './data/combat-recipes.json' with { type: 'json' };

const path = 'manuals/data/combat-recipes.json';
const recipePack = z.strictObject({
  formatVersion: z.literal(1),
  conditions: z.record(ManualConditionShape, combatCondition),
  recipes: z.record(z.string().min(1), z.strictObject({
    repeatForDamageKind: z.literal(true).optional(),
    hooks: z.array(z.object({ when: z.unknown().optional() }).passthrough()),
    modifiers: z.array(z.unknown()).optional(),
    statuses: z.array(z.unknown()).optional(),
    panel: z.array(z.unknown()).optional(),
  })),
});
const panelShape = z.array(z.strictObject({
  attr: z.enum(ATTR_NAMES), mode: z.enum(['add', 'multiply']), value: z.number(),
}));
const pack = validateCombatContent(recipePack, data, path);

type ManualCombatSource = { id: string; name: string; mechanism: ManualMechanism };
type CompiledManual = ReturnType<typeof loadCombatDefinitions> & { panel: z.output<typeof panelShape> };

// The fixed catalog has 48 manuals with nine trainable levels.
const compiled = new Map<string, CompiledManual>();
const cacheLimit = 48 * 9 + 32;

export function compileManualCombat(manual: ManualCombatSource, value: number) {
  const { id, name, mechanism } = manual;
  const { type, condition } = mechanism;
  const kinds = 'kinds' in mechanism ? mechanism.kinds : [];
  const key = JSON.stringify([id, name, type, condition, kinds, value]);
  const cached = compiled.get(key);
  if (cached) return cached;

  const recipe = pack.recipes[type];
  if (!recipe) throw new Error(`${path} · 功法机制不存在：${type}`);
  const bindings = {
    manualId: id, name, value,
    half: value / 2, boost: 1 + value, reduction: 1 - value, negative: -value,
    percent: Number((value * 100).toFixed(6)), scaledId: Math.round(value * 100_000_000),
    chanceInPanelUnits: value * DaoyouRule.hitChanceScale,
  };
  const readHooks = (damageKind: string) => bindCombatParameters(recipe.hooks, { ...bindings, damageKind }) as typeof recipe.hooks;
  const hooks = recipe.repeatForDamageKind ? kinds.flatMap(readHooks) : readHooks(kinds[0] ?? 'physical');
  const gate = pack.conditions[condition];
  const skill = {
    id: manualPassiveId(id), name, tags: [SkillTag.Passive], targeting: { side: TargetSide.Self }, effects: [],
    hooks: Object.keys(gate).length
      ? hooks.map(hook => ({ ...hook, when: { ...gate, ...(hook.when as z.output<typeof combatCondition> | undefined) } }))
      : hooks,
    ...(recipe.modifiers && { modifiers: bindCombatParameters(recipe.modifiers, bindings) }),
  };
  const pathWithId = `${path} · ${type} [${id}]`;
  const combat = loadCombatDefinitions({
    formatVersion: 1,
    skills: [skill],
    statuses: bindCombatParameters(recipe.statuses ?? [], bindings),
  }, pathWithId, id.split('.')[0]);
  const definitions = {
    ...combat,
    panel: freezeDefinition(validateCombatContent(panelShape, bindCombatParameters(recipe.panel ?? [], bindings), `${pathWithId}.panel`)),
  };

  if (compiled.size >= cacheLimit) compiled.delete(compiled.keys().next().value!);
  compiled.set(key, definitions);
  return definitions;
}
