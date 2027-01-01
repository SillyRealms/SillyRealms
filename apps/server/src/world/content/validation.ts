type WorldUI=z.infer<typeof worldUI>;
import { WORLD_CARD_VERSION } from './world-card-version.js';
import {componentEntries, worldUI} from './stage-ui.js';
import { z } from 'zod';
import { isReleaseVersion } from './release-version.js';

import { parseSRAssetUri, validateExternalAsset } from '../../infra/files/package-path.js';
import {
  validateStateSchema, validateStateValue,
  type StateSchema, type Json, StateValidationError,
} from '../state/schema/definition.js';
import {WorldError} from './error.js';
import { invalidUserNameReference, userNameReferenceHint } from './prompt-template.js';
import { compileTemplate } from '../../infra/templates/compiler.mjs';



const atomicStateSchema = z.custom<StateSchema>((value) => value !== null && typeof value === 'object');
const nonblank=z.string().refine(v=>v.trim().length>0,'Expected nonempty text');

function authorTemplate(source: string, ctx: z.RefinementCtx): void {
  try { compileTemplate(source); }
  catch (error) {
    ctx.addIssue({ code: 'custom', message: 'Invalid EJS template: ' + (error instanceof Error ? error.message : 'syntax error') });
  }
}

const authorContent = z.string().superRefine(authorTemplate);
const authorLoreContent = nonblank.superRefine(authorTemplate);
const id=z.string().trim().min(1);

const loadFields = z.object({
  mode:z.enum(['always','onMention','onDemand','never']).optional(), order:z.number().int().optional(),
  description:nonblank.optional(), keywords:z.array(nonblank).optional(),
  keywordLogic:z.enum(['any','all']).optional(), excludeKeywords:z.array(nonblank).optional(),
}).strict();
function validateLoad(rule:z.infer<typeof loadFields>,ctx:z.RefinementCtx) {
  if (rule.mode === 'onDemand' && !rule.description) ctx.addIssue({code:'custom',path:['description'],message:'Expected a reading hint'});
  if (rule.mode !== 'onDemand' && rule.description !== undefined) ctx.addIssue({code:'custom',path:['description'],message:'Only onDemand uses a reading hint'});
  for (const key of ['keywords','keywordLogic','excludeKeywords'] as const) {
    if (rule.mode !== 'onMention' && rule[key] !== undefined) ctx.addIssue({code:'custom',path:[key],message:'Only onMention uses keywords'});
  }
  if(rule.mode==='onMention' && !rule.keywords?.length) ctx.addIssue({code:'custom',path:['keywords'],message:'Expected at least one keyword'});
}
const load = loadFields.superRefine(validateLoad);
const assetReference = nonblank.superRefine((value, ctx) => {
  try {
    if (/^sr-asset:/i.test(value)) parseSRAssetUri(value, 'assets');
    else {
      if (!/^https?:\/\//i.test(value)) throw new Error('Expected an absolute HTTP(S) URL');
      validateExternalAsset(value);
    }
  } catch {
    ctx.addIssue({ code: 'custom', message: 'Expected an HTTP(S) URL or sr-asset://assets/ package path' });
  }
});
const resourceGroup = z.object({
  type: id, prompt: nonblank.optional(),
  items: z.array(z.strictObject({
    id, asset: assetReference, prompt: nonblank,
    characterIds: z.array(id).min(1).optional(),
    metadata: z.custom<Record<string,Json>>(v=>v!==null&&typeof v==='object'&&!Array.isArray(v)
      &&z.json().safeParse(v).success).optional(),
  })),
}).strict();
const resourceGroups = z.array(resourceGroup);

const componentId=z.string().regex(/^[A-Za-z_$][A-Za-z0-9_$-]*$/);
const componentView=z.object({type:z.literal('component'),component:componentId}).strict();
const presentationSchema=z.discriminatedUnion('type', [
  z.object({type:z.literal('markdown'),text:nonblank}).strict(),
  componentView,
]);
const character=z.object({id,name:nonblank,presentation:presentationSchema.optional(),prompt:authorContent.optional(),avatar:z.string().optional(),userSelectable:z.boolean().optional(),load:load.optional()}).strict().superRefine((item, ctx) => {
  if (item.load?.mode === 'onDemand' && !item.prompt?.trim()) ctx.addIssue({code:'custom', path:['prompt'], message:'Expected on-demand material content'});
});
// Preserve all own properties until state validation, including unsafe keys such as __proto__.
const openingOverrides=z.custom<Record<string,Json>>(v=>v!==null&&typeof v==='object'&&!Array.isArray(v)
  &&(Object.getPrototypeOf(v)===Object.prototype||Object.getPrototypeOf(v)===null));
export const openingSchema=z.object({id,name:nonblank,
  state:z.strictObject({run:openingOverrides}).optional(),
  userCharacterIds:z.array(id).min(1).optional(),content:nonblank.refine(value => !invalidUserNameReference.test(value), userNameReferenceHint),presentation:presentationSchema.optional()}).strict();
const lore=z.object({id,title:z.string().optional(),prompt:authorLoreContent,enabled:z.boolean().optional(),load:load.optional()}).strict();
function unique(items:{id:string}[],ctx:z.RefinementCtx) {
  const seen=new Set<string>();
  items.forEach((item,i)=>{if(seen.has(item.id)) ctx.addIssue({code:'custom',path:[i,'id'],message:'Duplicate ID'}); seen.add(item.id);});
}
const characters = z.array(character).superRefine(unique)
  .refine(items => items.some(item => item.userSelectable === true), 'Expected a selectable user character');
const extensions = z.custom<Record<string, Json>>(
  value => value !== null && typeof value === 'object' && !Array.isArray(value), 'Expected extension object',
).superRefine((value, ctx) => {
  for (const key of ['agents','defaultAgentId','cover_mosaic_enabled']) {
    if (value && Object.hasOwn(value,key)) ctx.addIssue({code:'custom',path:[key],message:'Unsupported extension field'});
  }
  if (value !== null && typeof value === 'object' && !Array.isArray(value) &&
    Object.hasOwn(value, 'coverMosaicEnabled') && typeof value.coverMosaicEnabled !== 'boolean') {
    ctx.addIssue({ code: 'custom', path: ['coverMosaicEnabled'], message: 'Expected boolean' });
  }
});
function publicationUrl(protocols: readonly string[], update = false) {
  return z.string().refine(value => {
    try {
      const url = new URL(value);
      return value === value.trim() && /^https?:\/\//i.test(value) && protocols.includes(url.protocol)
        && !url.username && !url.password && (!update || !url.hash);
    } catch { return false; }
  }, update ? 'Expected an absolute HTTPS update URL without credentials or fragment' : 'Expected an absolute HTTP(S) URL');
}
const publicationSchema = z.object({
  authors: z.array(z.object({ name: nonblank, url: publicationUrl(['http:', 'https:']).optional() }).strict()).min(1),
  creatorNotes: z.string().optional(),
  release: z.object({
    version: z.string().refine(isReleaseVersion, 'Expected a stable MAJOR.MINOR.PATCH version'),
    publishedAt: z.iso.datetime({ offset: true }),
    notes: z.string(),
  }).strict(),
  homepage: publicationUrl(['http:', 'https:']).optional(),
  updateUrl: publicationUrl(['https:'], true).optional(),
}).strict();
const worldData=z.object({
  id: z.string().regex(/^[a-z0-9][a-z0-9_-]{0,127}$/),
  publication: publicationSchema,
  name:id,presentation:presentationSchema.optional(),tags:z.array(id).optional(),cover:z.string().optional(),
  characters,
  openings:z.array(openingSchema).min(1).superRefine(unique),state:atomicStateSchema.optional(),
  resources:resourceGroups.optional(),
  lorebook:z.array(lore).superRefine(unique).optional(),ui:worldUI.optional(),extensions:extensions.optional()
}).strict();
const schema = z.object({ specVersion: z.literal(WORLD_CARD_VERSION), data: worldData }).strict();
export type WorldCard = z.infer<typeof schema>;

export class CardError extends WorldError {
  constructor(readonly path: string, readonly reason: string) {
    super('INVALID_WORLD_CARD', path + ': ' + reason);
  }
}

function location(parts: PropertyKey[]): string {
  return parts.reduce<string>((path, part) => path + (typeof part === 'number' ? '[' + part + ']' : '.' + String(part)), '$');
}

export function validateWorldStateDefinition(value: unknown): asserts value is StateSchema {
  try {
    validateStateSchema(value);
    for (const scope of ['global', 'session', 'run'] as const) {
      for (const [index, definition] of (value[scope] ?? []).entries()) {
        const path = '$.data.state.' + scope + '[' + index + ']';
        if (invalidUserNameReference.test(definition.description)) throw new CardError(path + '.description', userNameReferenceHint);
        for (const [key, rule] of Object.entries(definition.rules ?? {})) {
          if (invalidUserNameReference.test(rule)) throw new CardError(path + '.rules[' + JSON.stringify(key) + ']', userNameReferenceHint);
        }
      }
    }
  } catch (error) {
    if (error instanceof CardError) throw error;
    throw new CardError('$.data.state', error instanceof Error ? error.message : 'Invalid state definition');
  }
}

function checkCharacterIds(ids: string[], allowed: Set<string>, path: string, message: string) {
  const seen = new Set<string>();
  ids.forEach((id, position) => {
    const field = path + '[' + position + ']';
    if (!allowed.has(id)) throw new CardError(field, message);
    if (seen.has(id)) throw new CardError(field, 'Duplicate character ID');
    seen.add(id);
  });
}

/** Validate the author protocol and references without executing narrative rules. */
export function validateCard(raw: unknown): WorldCard {
  function depth(value: unknown, level: number): void {
    if (level > 64) throw new CardError('$', 'World exceeds maximum depth');
    if (value && typeof value === 'object') for (const child of Object.values(value)) depth(child, level + 1);
  }
  depth(raw, 0);
  const rawState = (raw as { data?: { state?: unknown } } | null)?.data?.state;
  if (rawState !== undefined) validateWorldStateDefinition(rawState);
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    const issue = parsed.error.issues[0]!;
    const path=issue.code==='unrecognized_keys'?[...issue.path,issue.keys[0]!]:issue.path;
    throw new CardError(location(path), issue.message);
  }
  const card: WorldCard = parsed.data;
  const characterIds = new Set(card.data.characters.map(character => character.id));
  card.data.lorebook?.forEach((entry, i) => {
    if (characterIds.has(entry.id)) throw new CardError('$.data.lorebook[' + i + '].id', 'Duplicate material ID: ' + entry.id);
  });
  validatePresentationReferences(card.data);
  const selectableIds = new Set(card.data.characters.filter(character => character.userSelectable).map(character => character.id));
  const runFields = new Map(card.data.state?.run?.map(field => [field.id, field]));
  card.data.openings.forEach((opening, index) => {
    if (opening.state) {
      try {
        for (const [id, value] of Object.entries(opening.state.run)) {
          const field = runFields.get(id);
          if (!field) throw new StateValidationError('STATE_NOT_FOUND', 'run', id);
          validateStateValue(field, value, id, 'run');
        }
      } catch (error) {
        if (!(error instanceof StateValidationError)) throw error;
        throw new CardError('$.data.openings[' + index + '].state.run.' + error.path,error.message);
      }
    }
    if (opening.userCharacterIds) checkCharacterIds(opening.userCharacterIds, selectableIds,
      `$.data.openings[${index}].userCharacterIds`, 'Expected a selectable character from this world');
  });
  return card;
}

export function validateComponents(value: unknown) { return componentEntries.parse(value); }

/** Check references without compiling author templates when reading installed worlds. */
export function validatePresentationReferences(data: {
  ui?: WorldUI | null | undefined;
  presentation?: unknown;
  characters: readonly unknown[];
  openings: readonly unknown[];
}) {
  const ids = new Set(data.ui?.components?.map(entry => entry.id));
  function check(value: unknown, path: string) {
    if (value && typeof value === 'object' && 'type' in value && value.type === 'component' &&
        (!('component' in value) || typeof value.component !== 'string' || !ids.has(value.component))) {
      throw new CardError(path + '.component', 'Component not found');
    }
  }
  check(data.presentation, '$.data.presentation');
  for (const group of ['characters', 'openings'] as const) {
    data[group].forEach((item, index) => {
      if (!item || typeof item !== 'object') return;
      const path = '$.data.' + group + '[' + index + ']';
      if (group === 'characters' && Object.hasOwn(item, 'order')) throw new CardError(path + '.order', 'Unexpected character field');
      if ('presentation' in item) check(item.presentation, path + '.presentation');
    });
  }
}
