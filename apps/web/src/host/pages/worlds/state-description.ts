import {i18n} from '../../../ui/i18n/instance.js';
import {validateStateValue, stateScopes, validateStateSchema, type Json, type StateDefinition, type StateSchema, type StateScope} from './state-validation.js';

type StateField = {
  key: string;
  path: string;
  type: StateDefinition['type'] | 'object' | 'array' | 'null' | 'unknown' | 'mixed';
  description: string;
  rootRule?: string;
};
export type StateDescriptionNode = StateField & {
  container: boolean;
  children: StateDescriptionNode[];
};
export type OpeningNode = StateField & {
  value: Json;
  count: number;
  children: (limit: number) => OpeningNode[];
};
export type StateDescriptionGroup = {scope: StateScope; nodes: StateDescriptionNode[]};

function valueType(value: Json) {
  if (value === null) return 'null';
  if (Array.isArray(value)) return 'array';
  if (typeof value === 'object') return 'object';
  if (typeof value === 'boolean') return 'boolean';
  return typeof value === 'number' ? 'number' : 'string';
}

function rootField({id, type, description, rules}: StateDefinition): StateField {
  const field: StateField = {key: id, path: id, type, description};
  if (rules && Object.hasOwn(rules, id) && rules[id] !== description) field.rootRule = rules[id]!;
  return field;
}

/** Called after schema validation. Rules describe templates, never individual array values. */
function describeRoot(definition: StateDefinition): StateDescriptionNode {
  const name = definition.id;
  const root: StateDescriptionNode = {...rootField(definition), container: definition.type === 'json', children: []};
  if (definition.type !== 'json') return root;
  const nodes = new Map<string, StateDescriptionNode>([[name, root]]);
  const child = (parent: StateDescriptionNode, key: string) => {
    const path = parent.path + (key === '[]' ? key : '.' + key);
    let node = nodes.get(path);
    if (!node) {
      node = {key, path, type: 'unknown', description: definition.rules?.[path] ?? '', container: false, children: []};
      nodes.set(path, node);
      parent.children.push(node);
    }
    parent.container = true;
    return node;
  };
  // Include declared future fields even when their parents are null or their arrays are empty.
  for (const path of Object.keys(definition.rules ?? {})) {
    let parent = root;
    for (const key of (path.match(/[^.[\]]+|\[\]/g) ?? []).slice(1)) parent = child(parent, key);
  }
  const visit = (node: StateDescriptionNode, value: Json): void => {
    if (node !== root) {
      const type = valueType(value);
      node.type = node.type === 'unknown' || node.type === type ? type : 'mixed';
    }
    if (value === null || typeof value !== 'object') return;
    node.container = true;
    if (Array.isArray(value)) {
      const element = child(node, '[]');
      for (const item of value) visit(element, item);
    } else {
      for (const [key, item] of Object.entries(value)) visit(child(node, key), item);
    }
  };
  visit(root, definition.value);
  return root;
}

export function describeWorldState(state: StateSchema | undefined): StateDescriptionGroup[] {
  if (state !== undefined) validateStateSchema(state);
  const groups: StateDescriptionGroup[] = [];
  for (const scope of stateScopes) {
    const definitions = state?.[scope] ?? [];
    if (definitions.length) groups.push({scope, nodes: definitions.map(describeRoot)});
  }
  return groups;
}

export function stateDescriptionLabel(node: StateField): string {
  return node.key === '[]' ? i18n.t('worlds:eachItem') : node.key;
}

export function shouldEnterStateDetail(mobile: boolean, depth: number): boolean {
  return mobile && depth >= 2;
}

// The preview shows actual array elements. Only their rules use the [] wildcard.
function openingNode(field: StateField, value: Json, rules: StateDefinition['rules']): OpeningNode {
  const keys = value && typeof value === 'object' && !Array.isArray(value) ? Object.keys(value) : [];
  const count = Array.isArray(value) ? value.length : keys.length;
  const children = (limit: number): OpeningNode[] => {
    if (value === null || typeof value !== 'object') return [];
    return Array.from({length: Math.min(count, limit)}, (_, index) => {
      const key = Array.isArray(value) ? '[' + index + ']' : keys[index]!;
      const path = field.path + (Array.isArray(value) ? key : '.' + key);
      const item = Array.isArray(value) ? value[index]! : value[key]!;
      const description = rules?.[path.replace(/\[\d+\]/g, '[]')] ?? '';
      return openingNode({key, path, description, type: valueType(item)}, item, rules);
    });
  };
  return {...field, value, count, children};
}

/** Display the same root-value projection used when creating the opening. */
export function openingValues(schema: StateSchema, values: Record<string, Json> = {}): OpeningNode[] {
  const definitions = schema.run ?? [];
  const keys = new Set(definitions.map(item => item.id));
  if (Object.keys(values).some(key => !keys.has(key))) throw Error('STATE_SCHEMA_MISMATCH');
  return definitions.map(definition => {
    const {id} = definition;
    const value = Object.hasOwn(values, id) ? values[id] : definition.value;
    validateStateValue(definition, value, id, 'run');
    return openingNode(rootField(definition), value, definition.rules);
  });
}
