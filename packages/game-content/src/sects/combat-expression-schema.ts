import { z } from 'zod';

type ScopeEdge = { result: string } | { hook: true } |
  { capture: 'sample' | 'sampleSnapshot' | 'targets' | 'targetMembers' } |
  { beforeRefresh: true };
export type ExpressionScopeEdge = ScopeEdge;
type Schema = z.core.$ZodType;
export type ExpressionPath = (string | number)[];
type RecordValue = Record<string, unknown>;

const expressions = z.registry<{ expression: true }>();
const scopes = z.registry<{ edge?: ScopeEdge; children?: Partial<Record<string, ScopeEdge>> }>();
export function expressionField<T extends z.ZodType>(schema: T): T {
  expressions.add(schema, { expression: true });
  return schema;
}

/** Annotate a freshly declared schema edge without changing its editor encoding. */
export function expressionScope<T extends z.ZodType>(schema: T, scope: ScopeEdge): T {
  scopes.add(schema, { edge: scope });
  return schema;
}

export function resultScope<T extends z.ZodType>(slot: string, schema: T): T {
  return expressionScope(schema, { result: slot });
}

/** Keep distinct child scopes when a field intentionally shares its schema with another field. */
export function expressionChildScopes<T extends z.ZodObject>(schema: T, children: Partial<Record<keyof T['shape'], ScopeEdge>>): T {
  scopes.add(schema, { children });
  return schema;
}

function record(value: unknown): value is RecordValue {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function unwrap(schema: Schema): Schema {
  return schema instanceof z.ZodOptional || schema instanceof z.ZodLazy ? unwrap(schema.unwrap()) : schema;
}

const discriminators = new WeakMap<Schema, ReadonlyArray<readonly [string, ReadonlySet<unknown>]>>();

// The caller has already validated the object. Select the declared variant using its
// literal/enum fields and admitted keys, without parsing the effect subtree a second time.
function fits(schema: Schema, value: unknown): boolean {
  const node = unwrap(schema);
  if (node instanceof z.ZodObject) {
    if (!record(value)) return false;
    let tags = discriminators.get(node);
    if (!tags) {
      tags = Object.entries(node.shape).flatMap(([name, child]) => {
        const field = unwrap(child);
        if (field instanceof z.ZodLiteral) return [[name, field.values] as const];
        if (field instanceof z.ZodEnum) return [[name, new Set(field.options)] as const];
        return [];
      });
      discriminators.set(node, tags);
    }
    return tags.every(([key, allowed]) => value[key] === undefined || allowed.has(value[key])) &&
      Object.keys(value).every(key => Object.hasOwn(node.shape, key));
  }
  if (node instanceof z.ZodUnion) return node.options.some(option => fits(option, value));
  if (node instanceof z.ZodLiteral) return node.values.has(value as never);
  if (node instanceof z.ZodEnum) return node.options.includes(value as never);
  if (node instanceof z.ZodArray || node instanceof z.ZodTuple) return Array.isArray(value);
  if (node instanceof z.ZodRecord) return record(value);
  if (node instanceof z.ZodNumber) return typeof value === 'number';
  if (node instanceof z.ZodString) return typeof value === 'string';
  return true;
}

/** Traverse only declared expression fields and their lexical scope edges. */
export function visitCombatExpressions<Scope>(
  shape: Schema, value: unknown, root: Scope,
  extend: (scope: Scope, edge: ScopeEdge, parent: RecordValue | undefined) => Scope,
  visit: (value: string, path: ExpressionPath, scope: Scope) => void,
): void {
  function walk(schema: Schema, value: unknown, path: ExpressionPath, scope: Scope, parent?: RecordValue) {
    if (value === undefined || value === null) return;
    const annotation = scopes.get(schema);
    const edge = annotation?.edge;
    if (edge) scope = extend(scope, edge, 'hook' in edge && record(value) ? value : parent);
    if (typeof value === 'string' && expressions.has(schema)) {
      visit(value, path, scope);
      return;
    }
    if (schema instanceof z.ZodOptional || schema instanceof z.ZodLazy) walk(schema.unwrap(), value, path, scope, parent);
    else if (schema instanceof z.ZodUnion) {
      const option = schema.options.find(option => fits(option, value));
      if (option) walk(option, value, path, scope, parent);
    } else if (record(value)) {
      if (schema instanceof z.ZodObject)
        for (const [key, child] of Object.entries(value)) {
          const field = schema.shape[key];
          const childEdge = annotation?.children?.[key];
          if (field) walk(field, child, [...path, key], childEdge ? extend(scope, childEdge, value) : scope, value);
        }
      if (schema instanceof z.ZodRecord)
        for (const [key, child] of Object.entries(value)) walk(schema.valueType, child, [...path, key], scope, value);
    } else if (Array.isArray(value)) {
      if (schema instanceof z.ZodArray) value.forEach((child, i) => walk(schema.element, child, [...path, i], scope));
      if (schema instanceof z.ZodTuple) value.forEach((child, i) => {
        const field = schema.def.items[i] ?? schema.def.rest;
        if (field) walk(field, child, [...path, i], scope);
      });
    }
  }
  walk(shape, value, [], root);
}
