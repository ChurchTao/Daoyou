import { EffectType } from '@daoyou/combat-core/enums';
import { z } from 'zod';
import { EFFECT_BLOCK_PATTERN, EFFECT_LIBRARY_PATTERN, EFFECT_PARAMETER_PATTERN, EFFECT_PARAMETER_TYPES } from './combat-authoring.js';
import { combatCondition, combatExpression, combatModifier, configuredEffect, configuredHook, spellImpact } from './combat-effect-shapes.js';
import { sectCombatSkillShape } from './combat-skill-shape.js';
import { combatStatusShape } from './combat-status-shape.js';

type JsonSchema = z.core.JSONSchema.JSONSchema;
const effectTypes = new Set<string>(Object.values(EffectType));
const effectReference: JsonSchema = { $ref: '#/$defs/effectBlockReference' };
const definitionPrefix = '#/$defs/';
const sharedSchemas = {
  combatCondition, combatExpression, combatModifier, combatEffect: configuredEffect, combatHook: configuredHook,
  combatSkill: sectCombatSkillShape, combatStatus: combatStatusShape, spellImpact,
};
const numericBounds = ['minimum', 'maximum', 'exclusiveMinimum', 'exclusiveMaximum', 'multipleOf'] as const;

function referencedDefinitions(schema: JsonSchema, sharedSchema?: string): Record<string, JsonSchema> {
  const definitions = schema.$defs ?? {};
  const used = new Set<string>();
  const visit = (value: unknown) => {
    if (Array.isArray(value)) { value.forEach(visit); return; }
    if (!value || typeof value !== 'object') return;
    const node = value as JsonSchema;
    if (node.$ref?.startsWith(definitionPrefix)) {
      const name = node.$ref.slice(definitionPrefix.length);
      if (sharedSchema && Object.hasOwn(sharedSchemas, name)) node.$ref = sharedSchema + node.$ref;
      else if (!used.has(name)) {
        used.add(name);
        visit(definitions[name]);
      }
    }
    for (const [key, child] of Object.entries(node)) if (key !== '$defs') visit(child);
  };
  visit(schema);
  return Object.fromEntries(Object.entries(definitions).filter(([name]) => used.has(name)));
}

/** Add the compile-time effect library vocabulary to the validated runtime shape. */
export function createCombatEditorSchema(shape: z.ZodType, title: string, sharedSchema?: string): JsonSchema {
  const metadata = z.registry<{ id: string }>();
  for (const [id, definition] of Object.entries(sharedSchemas)) metadata.add(definition, { id });
  const schema = z.toJSONSchema(shape, { metadata, reused: 'ref', cycles: 'ref' });
  const definitions = schema.$defs ?? {};
  const referenced = (node: JsonSchema) => node.$ref ? definitions[node.$ref.split('/').at(-1)!] : undefined;
  const typeTag = (node: JsonSchema): string | undefined => {
    const tag = node.properties?.type;
    if (!tag || typeof tag !== 'object') return;
    const target = referenced(tag);
    const literal = tag.const ?? (target && target.const);
    return typeof literal === 'string' ? literal : undefined;
  };
  const acceptsEffect = (node: JsonSchema, visited = new Set<JsonSchema>()): boolean => {
    if (visited.has(node)) return false;
    visited.add(node);
    const target = referenced(node);
    const tag = typeTag(node);
    return (tag !== undefined && effectTypes.has(tag)) ||
      Boolean(target && acceptsEffect(target, visited)) ||
      [node.anyOf, node.oneOf, node.allOf].some(options => options?.some(option => acceptsEffect(option, visited)));
  };
  const convert = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(convert);
    if (!value || typeof value !== 'object') return value;
    const node = value as JsonSchema;
    const authored = Object.fromEntries(Object.entries(node).map(([key, child]) => [key, convert(child)])) as JsonSchema;
    // Zod emits derived numeric bounds beside a reference to a shared base type.
    if (node.$ref && !node.type && numericBounds.some(key => node[key] !== undefined)) {
      const type = referenced(node)?.type;
      if (type === 'number' || type === 'integer') authored.type = type;
    }
    if (authored.prefixItems?.length === 0) delete authored.prefixItems;
    if (node.items && typeof node.items === 'object' && !Array.isArray(node.items) &&
      acceptsEffect(node.items) && authored.items && typeof authored.items === 'object' && !Array.isArray(authored.items)) {
      authored.items = { anyOf: [authored.items, effectReference] };
    }
    return authored;
  };
  const authored = convert(schema) as JsonSchema;
  const pattern = EFFECT_BLOCK_PATTERN.source;
  const parameterPattern = EFFECT_PARAMETER_PATTERN.source;
  authored.title = title;
  authored.$defs ??= {};
  authored.$defs.effectParameter = {
    type: 'object',
    properties: { param: { type: 'string', pattern: parameterPattern } },
    required: ['param'],
    additionalProperties: false,
  };
  authored.$defs.effectBlockReference = {
    type: 'object',
    properties: {
      use: { type: 'string', pattern },
      args: {
        type: 'object',
        propertyNames: { pattern: parameterPattern },
        additionalProperties: { anyOf: [
          { type: 'number' }, { type: 'string' }, { type: 'boolean' },
          { $ref: definitionPrefix + 'effectParameter' },
        ] },
      },
    },
    required: ['use'],
    additionalProperties: false,
  };
  authored.properties ??= {};
  authored.properties.effectImports = {
    type: 'array',
    items: { type: 'string', pattern: EFFECT_LIBRARY_PATTERN.source },
    uniqueItems: true,
  };
  authored.properties.effectBlocks = {
    type: 'object',
    propertyNames: { pattern },
    additionalProperties: { anyOf: [{ $ref: definitionPrefix + 'combatEffect' }, effectReference, {
      type: 'object',
      properties: {
        params: {
          type: 'object',
          propertyNames: { pattern: parameterPattern },
          additionalProperties: { enum: [...EFFECT_PARAMETER_TYPES] },
        },
        effect: {
          type: 'object',
          description: '使用 { "param": "参数名" } 绑定完整值。展开后的效果在实际引用位置校验。',
        },
      },
      required: ['params', 'effect'],
      additionalProperties: false,
    }] },
  };
  authored.$defs = referencedDefinitions(authored, sharedSchema);
  return authored;
}
