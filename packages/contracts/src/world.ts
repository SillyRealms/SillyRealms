import {z} from 'zod';
import {id} from './agent-ui.js';
import {contributions,type Json} from './stage.js';

const text=z.string();
const presentation=z.discriminatedUnion('type',[
  z.strictObject({type:z.literal('markdown'),text}),
  z.strictObject({type:z.literal('component'),component:id}),
]);
const load=z.strictObject({
  mode:z.enum(['always','onMention','onDemand','never']).optional(),order:z.int().optional(),
  description:text.optional(),keywords:z.array(text).optional(),keywordLogic:z.enum(['any','all']).optional(),
  excludeKeywords:z.array(text).optional(),
});
const field=z.strictObject({
  type:z.enum(['string','number','boolean','json']),id,value:z.json(),description:text,
  rules:z.record(text,text).optional(),min:z.number().optional(),max:z.number().optional(),
});
const fields=z.array(field).optional();
// Keep all own JSON keys, including keys skipped by object parsers.
const dictionary=z.custom<Record<string,z.core.util.JSONType>>(v=>v!==null&&typeof v==='object'&&!Array.isArray(v)&&z.json().safeParse(v).success);
export const worldPresentation=z.strictObject({
  specVersion:z.literal('1.0'),worldId:id,revision:z.int().positive(),id,name:id,
  publication:z.strictObject({
    authors:z.array(z.strictObject({name:text,url:text.optional()})),creatorNotes:text.optional(),
    release:z.strictObject({version:text,publishedAt:text,notes:text}),homepage:text.optional(),updateUrl:text.optional(),
  }),
  presentation:presentation.optional(),tags:z.array(text),cover:text.optional(),
  characters:z.array(z.strictObject({id,name:text,presentation:presentation.optional(),prompt:text.optional(),
    avatar:text.optional(),userSelectable:z.boolean().optional(),load:load.optional()})),
  openings:z.array(z.strictObject({id,name:text,content:text,presentation:presentation.optional(),
    userCharacterIds:z.array(id).optional(),state:z.strictObject({run:dictionary}).optional()})),
  lorebook:z.array(z.strictObject({id,title:text.optional(),prompt:text,enabled:z.boolean().optional(),load:load.optional()})),
  state:z.strictObject({global:fields,session:fields,run:fields}).optional(),
  resources:z.array(z.strictObject({type:id,prompt:text.optional(),items:z.array(z.strictObject({
    id,asset:text,prompt:text,characterIds:z.array(id).optional(),metadata:dictionary.optional(),
  }))})),
  ui:z.strictObject({components:z.array(z.strictObject({id,path:text})).optional(),style:text.optional(),
    slots:contributions.slots.optional(),messageRules:contributions.messageRules.optional()}).optional(),
  extensions:dictionary.optional(),
});
export const worldDisplay=worldPresentation.extend({userCharacterId:id,openingId:id});
type Immutable<T>=[z.core.util.JSONType] extends [T]?Json:T extends object?{readonly [K in keyof T]:Immutable<T[K]>}:T;
export type WorldPresentation=z.infer<typeof worldPresentation>;
export type WorldDisplay=z.infer<typeof worldDisplay>;
export type WorldDefinition=Immutable<WorldPresentation>;
export type BoundWorld=WorldDefinition & Readonly<{userCharacterId:string;openingId:string}>;

const stored=z.strictObject({scope:z.enum(['global','session'])});
const run=z.strictObject({scope:z.literal('run'),threadId:id.optional(),runId:id});
export const latestRunSnapshotRequest=run.pick({threadId:true});
export const previousRunSnapshotRequest=run.pick({threadId:true,runId:true});
export const stateTarget=z.union([stored,run.partial({runId:true})]);
export const stateWriteTarget=z.union([stored,run]);
export const stateChange=z.union([stored.extend({path:id,value:z.json()}),run.required().extend({path:id,value:z.json()})]);
export type StateTarget=z.infer<typeof stateTarget>;
export type StateWriteTarget=z.infer<typeof stateWriteTarget>;
export type StateChange={path:string;value:Json}&(z.infer<typeof stored>|Required<z.infer<typeof run>>);
export type Field={path:string;value?:Json};
export type RunSnapshot=Readonly<{
  threadId:string;
  runId:string;
  version:number;
  values:Readonly<Record<string,Json>>;
}>;
export type WriteResult={
  scope:StateTarget['scope'];path:string;success:boolean;errorCode:string|null;errorMessage:string|null;
  stateScope?:StateTarget['scope'];statePath?:string;rulePath?:string;
};
export interface StateReader {
  query(target:StateTarget,paths?:readonly string[]):Promise<readonly Field[]>;
  /** 可见范围内最近一次实际保存的世界状态快照。没有快照时返回 null。 */
  latestRunSnapshot(options?:z.input<typeof latestRunSnapshotRequest>):Promise<RunSnapshot|null>;
  /** 严格早于指定轮次的最近一份快照。跳过未保存状态的轮次。 */
  previousRunSnapshot(options:z.input<typeof previousRunSnapshotRequest>):Promise<RunSnapshot|null>;
}
export interface StateAPI extends StateReader {
  update(target:StateWriteTarget,updates:readonly {path:string;value:Json}[]):Promise<readonly WriteResult[]>;
}
