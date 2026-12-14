import { formatContentPackErrors } from '@daoyou/game-domain/content-pack-errors';
import { z } from 'zod';
import effectLibraries from '../combat/data/effect-libraries.json' with { type: 'json' };

export const EFFECT_BLOCK_PATTERN = /^[a-zA-Z][a-zA-Z0-9_.-]*$/;
export const EFFECT_LIBRARY_PATTERN = /^[a-zA-Z][a-zA-Z0-9_-]*$/;
export const EFFECT_PARAMETER_PATTERN = /^[a-zA-Z][a-zA-Z0-9_]*$/;
export const EFFECT_PARAMETER_TYPES = ['number', 'string', 'boolean', 'expression'] as const;

const parameterName = z.string().regex(EFFECT_PARAMETER_PATTERN);
const parameterTypes = z.enum(EFFECT_PARAMETER_TYPES);
const blockShape = z.record(z.string().regex(EFFECT_BLOCK_PATTERN), z.unknown());
const importShape = z.array(z.string().regex(EFFECT_LIBRARY_PATTERN));
const libraryShape = z.strictObject({ effectImports: importShape.optional(), effectBlocks: blockShape });
const templateShape = z.strictObject({
  params: z.record(parameterName, parameterTypes),
  effect: z.record(z.string(), z.unknown()),
});
const referenceShape = z.strictObject({
  use: z.string().regex(EFFECT_BLOCK_PATTERN),
  args: z.record(parameterName, z.unknown()).optional(),
});
const parameterReferenceShape = z.strictObject({ param: parameterName });
const formatReferenceShape = z.strictObject({ format: z.string() });
const MAX_EFFECT_DEPTH = 48;
const MAX_EXPANDED_VALUES = 100_000;

type Path = (string | number)[];
type ParameterType = z.output<typeof parameterTypes>;
type Scalar = number | string | boolean;
type Binding = { type: ParameterType; value?: Scalar };
type Bindings = ReadonlyMap<string, Binding>;
type Block = { scope: Scope; name: string; params: ReadonlyMap<string, ParameterType>; effect: unknown };
type Scope = { namespace?: string; blocks: ReadonlyMap<string, Block>; imports: ReadonlyMap<string, Scope> };

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function issue(path: Path, message: string): never {
  throw new Error(`${path.join('.') || '<root>'} · ${message}`);
}

function at<T>(shape: z.ZodType<T>, value: unknown, path: Path, label: string): T {
  const result = shape.safeParse(value);
  if (!result.success) issue(path, formatContentPackErrors(label, value, result.error.issues));
  return result.data;
}

function buildScopes(language: z.output<typeof libraryShape>, libraries: Readonly<Record<string, unknown>>) {
  const loaded = new Map<string, Scope>();
  const active = new Set<string>();
  function build(source: z.output<typeof libraryShape>, namespace?: string): Scope {
    const path = namespace ? ['effectLibraries', namespace] : [];
    const imports = new Map<string, Scope>();
    for (const [index, name] of (source.effectImports ?? []).entries()) {
      const location = [...path, 'effectImports', index];
      if (imports.has(name)) issue(location, '重复导入效果库：' + name);
      if (!Object.hasOwn(libraries, name)) issue(location, '未知效果库：' + name);
      if (active.has(name)) issue(location, '效果库循环：' + [...active, name].join(' → '));
      if (active.size >= MAX_EFFECT_DEPTH) issue(location, '效果库导入超过深度限制');
      let library = loaded.get(name);
      if (!library) {
        active.add(name);
        library = build(at(libraryShape, libraries[name], ['effectLibraries', name], '效果库'), name);
        active.delete(name);
        loaded.set(name, library);
      }
      imports.set(name, library);
    }
    const blocks = new Map<string, Block>();
    const scope = { namespace, imports, blocks };
    for (const [name, value] of Object.entries(source.effectBlocks)) {
      if ([...imports.keys()].some(library => name.startsWith(library + '.')))
        issue([...path, 'effectBlocks', name], '效果块名称与已导入的效果库同名');
      const template = isRecord(value) && Object.hasOwn(value, 'params')
        ? at(templateShape, value, [...path, 'effectBlocks', name], '参数效果块')
        : undefined;
      blocks.set(name, { scope, name, params: new Map(Object.entries(template?.params ?? {})),
        effect: template ? template.effect : value });
    }
    return scope;
  }
  const local = build(language);
  return { local, scopes: [...loaded.values(), local] };
}

function boundParameter(value: unknown, bindings: Bindings, path: Path): Binding {
  const { param } = at(parameterReferenceShape, value, path, '参数引用');
  const binding = bindings.get(param);
  if (!binding) issue(path, '未声明效果块参数：' + param);
  return binding;
}

/** Bind content parameters such as names and rank values before runtime shape validation. */
export function bindCombatParameters(data: unknown, values: Readonly<Record<string, Scalar>>): unknown {
  const bindings: Bindings = new Map(Object.entries(values).map(([name, value]) => [
    name, bindArgument(typeof value as Exclude<ParameterType, 'expression'>, value, new Map(), [name]),
  ]));
  function visit(value: unknown, path: Path): unknown {
    if (Array.isArray(value)) return value.map((child, index) => visit(child, [...path, index]));
    if (!isRecord(value)) return value;
    if (Object.hasOwn(value, 'param')) return boundParameter(value, bindings, path).value;
    if (Object.hasOwn(value, 'format')) {
      const { format } = at(formatReferenceShape, value, path, '文本参数绑定');
      return format.replace(/\{([A-Za-z][A-Za-z0-9_]*)\}/g,
        (_whole, param: string) => String(boundParameter({ param }, bindings, path).value));
    }
    return Object.fromEntries(Object.entries(value).map(([key, child]) => [key, visit(child, [...path, key])]));
  }
  return visit(data, []);
}

function bindArgument(type: ParameterType, value: unknown, bindings: Bindings, path: Path): Binding {
  const binding = isRecord(value) && Object.hasOwn(value, 'param')
    ? boundParameter(value, bindings, path) : undefined;
  const argument = binding ? binding.value : value;
  const actual = binding?.type ?? typeof argument;
  if (argument !== undefined && typeof argument !== 'string' && typeof argument !== 'boolean' &&
    !(typeof argument === 'number' && Number.isFinite(argument))) issue(path, '效果块参数必须为有限数值、字符串或布尔值');
  if (actual !== type && !(type === 'expression' && (actual === 'number' || actual === 'string')))
    issue(path, '效果块参数需要 ' + type + '，收到 ' + actual);
  return { type, value: argument as Scalar | undefined };
}

function blockLabel(block: Block): string {
  return block.scope.namespace ? `${block.scope.namespace}.${block.name}` : block.name;
}

type AuthoringOptions = {
  libraries?: Readonly<Record<string, unknown>>;
  effectShape?: z.ZodType;
};

/** Expand compile-time effects before the consuming pack validates their actual placement. */
export function normalizeCombatAuthoring(data: unknown, options: AuthoringOptions = {}): unknown {
  if (!isRecord(data)) return data;
  const { effectImports, effectBlocks, ...pack } = data;
  const scopeInputs = {
    effectImports: at(importShape.optional(), effectImports, ['effectImports'], '效果库导入'),
    effectBlocks: at(blockShape, effectBlocks === undefined ? {} : effectBlocks, ['effectBlocks'], '效果块'),
  };
  const { local, scopes } = buildScopes(scopeInputs, options.libraries ?? effectLibraries);
  let values = 0;
  let unresolvedParameters = 0;
  function expand(value: unknown, scope: Scope, bindings: Bindings, path: Path, active: readonly Block[], effectSlot = false): unknown {
    if (++values > MAX_EXPANDED_VALUES || path.length + active.length > MAX_EFFECT_DEPTH)
      issue(path, '展开后的战斗配置超过大小或深度限制');
    if (Array.isArray(value))
      return value.map((child, index) => expand(child, scope, bindings, [...path, index], active, true));
    if (!isRecord(value)) return value;
    if (Object.hasOwn(value, 'param')) {
      const bound = boundParameter(value, bindings, path).value;
      if (bound !== undefined) return bound;
      unresolvedParameters++;
      return value;
    }
    if (!Object.hasOwn(value, 'use'))
      return Object.fromEntries(Object.entries(value).map(([key, child]) => [key, expand(child, scope, bindings, [...path, key], active)]));

    if (!effectSlot) issue(path, '效果块只能在效果数组中引用');
    const { use, args = {} } = at(referenceShape, value, path, '未知效果块或效果块引用带有额外字段');
    const separator = use.indexOf('.');
    const library = separator === -1 ? undefined : scope.imports.get(use.slice(0, separator));
    const block = scope.blocks.get(use) ?? library?.blocks.get(use.slice(separator + 1));
    if (!block) issue(path, '未知效果块：' + use);
    if (active.includes(block)) issue(path, '效果块循环：' + [...active, block].map(blockLabel).join(' → '));
    for (const key of Object.keys(args)) {
      if (!block.params.has(key)) issue([...path, 'args', key], '未知效果块实参：' + key);
    }
    const bound = new Map<string, Binding>();
    for (const [name, type] of block.params) {
      const location = [...path, 'args', name];
      if (!Object.hasOwn(args, name)) issue(location, '缺少效果块参数：' + name);
      bound.set(name, bindArgument(type, args[name], bindings, location));
    }
    return expand(block.effect, block.scope, bound, path, [...active, block], true);
  }

  for (const scope of scopes) {
    for (const block of scope.blocks.values()) {
      const path = ['effectBlocks', blockLabel(block)];
      const bindings = new Map([...block.params].map(([name, type]) => [name, { type }]));
      const before = unresolvedParameters;
      const expanded = expand(block.effect, scope, bindings, path, [block], true);
      if (unresolvedParameters === before && options.effectShape) at(options.effectShape, expanded, path, '效果块');
    }
  }
  return expand(pack, local, new Map(), [], []);
}
