import {assetQuery,assetRead} from './assets.js';
import {z} from 'zod';
import {id,formal,temporary,direct} from './agent-ui.js';
import {runtimeConfig,storyExpansion,sessionDetail,sessionInfo,type WorldPresentation,type StageView} from './session.js';
import {directory,providerRef,type ComponentSource} from './stage.js';
import {toolSelector,type ProviderRef} from './plugin.js';
import {eventEnvelope,toolDetailQuery,type RunPage} from './session-events.js';

const rows=z.array(providerRef.safeExtend({id,enabled:z.boolean()}));
export const view=sessionDetail.extend({ui:directory,threadId:id,runtimeConfig:runtimeConfig.omit({observationEnabled:true}),
  effectiveUI:z.strictObject({slots:rows,messageRules:rows})});
function checkTarget<T extends {sessionId:string}>(result:T,id:string){
  if(result.sessionId!==id)throw Error('VIEW_TARGET');
  return result;
}
export const readView=(data:unknown,id:string)=>checkTarget(sessionDetail.parse(data),id);
export const readInfo=(data:unknown,id:string)=>checkTarget(sessionInfo.parse(data),id);
export const protocol=16;
export type Locale='zh-CN'|'en'|'ja';
const theme=z.object({id:z.string(),mode:z.string(),colors:z.record(z.string(),z.string()),frame:z.string(),host:z.string(),reading:z.string().optional()});
export type Theme=z.infer<typeof theme>;
export type SourceFile=ComponentSource & ProviderRef & {flat?:boolean;scope:string};
export type Draft={text:string;revision:number};
export type Recovery={id:string;text:string};
export type Surface={locale:Locale;theme?:Theme;api:string};
const target=providerRef.safeExtend({id,version:id});
const contribution=target.safeExtend({kind:z.enum(['slot','rule'])});
export const layout=z.strictObject({side:z.enum(['left','right']),narrow:z.boolean(),open:z.boolean(),selected:z.string(),width:z.int().min(200).max(100000)});
export type SidebarLayout=z.infer<typeof layout>;
export type Contribution=z.infer<typeof contribution>;
export type StageUpdate={view:StageView};
const control=z.discriminatedUnion('type',[
  z.strictObject({type:z.literal('ui.locate'),target:target.nullable()}),
  z.strictObject({type:z.literal('ui.retry'),instance:z.uuid()}),
  z.strictObject({type:z.literal('ui.story.restore'),key:storyExpansion.keyof(),expanded:z.boolean()}),
]);
const feedback=z.discriminatedUnion('type',[
  z.strictObject({type:z.literal('ui.located'),target,status:z.enum(['found','empty','closed','narrow'])}),
  z.strictObject({type:z.literal('ui.layout.changed'),layout}),
  z.strictObject({type:z.literal('ui.story.expanded'),key:storyExpansion.keyof(),expanded:z.boolean()}),
  z.strictObject({type:z.literal('ui.storyAfter.selected'),target}),
  z.strictObject({type:z.literal('ui.storyRunAside.selected'),target}),
  z.strictObject({type:z.literal('ui.instance.error'),instance:z.uuid(),target:contribution,phase:z.enum(['load','compile','render','stale','clear'])}),
]);
export type UIControl=z.infer<typeof control>;
export type Feedback=z.infer<typeof feedback>;
export type FrameKind=Boot['kind'];
export type FrameLayout=Boot['layout'];
export type Boot=Surface&({kind:'session';layout:'fill';layouts:SidebarLayout[];storyAfterSelection?:string;storyRunAsideSelection?:string;draft:Draft;recoveries?:Recovery[];history:RunPage;stage:StageUpdate}
  |{kind:'plugin';layout:'fill'|'autoHeight';entry:string;files:SourceFile[];catalog?:never}
  |{kind:'world';layout:'autoHeight';world:WorldPresentation;entry:string;files:SourceFile[];catalog:readonly {id:string;path:string}[]});
export type Identity={scope:string}&(ProviderRef|{providerType:'platform';providerId:''});
export type Controls<S>={signal?:S;progress?:(event:string,value:unknown)=>void};
export type Invoke<S>=<T>(scope:string,method:Method,input:unknown,controls?:Controls<S>)=>Promise<T>;
const thread=z.strictObject({threadId:id.optional()});
const run=thread.extend({runId:id});
const field=run.extend({key:id});
const mutable=field.extend({version:z.int().nonnegative().optional()});
const page={limit:z.int().positive().optional(),cursor:id.optional()};
// Keep original keys for World validation, including keys that record parsers strip.
const stateValue=z.custom<import('./stage.js').Json>(value=>z.json().safeParse(value).success);
import {latestRunSnapshotRequest,previousRunSnapshotRequest,stateTarget,stateWriteTarget} from './world.js';
const group=z.strictObject({scope:id,scopeId:z.string()});
const addr=group.extend({key:id});
const change=addr.extend({ifMatch:z.strictObject({id,version:z.int().positive()}).optional()});
export const methods={
  'component.load':providerRef.safeExtend({id,path:id,version:id,instance:z.uuid(),contribution:contribution.optional()}),
  'component.release':z.strictObject({instance:z.uuid()}),
  'agent.run':formal,'agent.execute':temporary,'agent.complete':direct,
  'threads.create':z.strictObject({id}),'threads.get':z.strictObject({id}),'threads.delete':z.strictObject({id}),
  'threads.list':z.strictObject(page),'runs.query':thread.extend(page),'runs.get':run,'runs.deleteTail':run,'threads.usage':thread,'runs.stop':run,
  'contexts.list':z.strictObject({threadId:id,tool:toolSelector.optional()}),'contexts.detail':z.strictObject({threadId:id,entryId:id}),
  'runs.toolDetail':toolDetailQuery.extend({threadId:id,runId:id}),
  'runData.get':field.extend({sessionId:id.optional()}),
  'runData.query':thread.extend({...page,key:id,sessionId:id.optional()}),'runData.set':mutable.extend({value:z.json()}),'runData.delete':mutable,
  'state.query':z.strictObject({target:stateTarget,paths:z.array(z.string()).optional()}),
  'state.latestRunSnapshot':latestRunSnapshotRequest,
  'state.previousRunSnapshot':previousRunSnapshotRequest,
  'state.update':z.strictObject({target:stateWriteTarget,updates:z.array(z.strictObject({path:id,value:stateValue}))}),
  'plugin.get':addr,'plugin.list':group.extend(page),'plugin.set':change.extend({value:z.json(),sort:z.int().optional()}),'plugin.delete':change,
  'models.list':z.strictObject(page),'models.describe':z.strictObject({modelConfigId:id,operation:z.literal('tts')}),
  'media.image':z.record(z.string(),z.json()),'media.tts':z.record(z.string(),z.json()),
  'assets.get':assetQuery,
  'assets.read':assetRead,
  'assets.write':z.strictObject({path:id,bytes:z.instanceof(ArrayBuffer)}),
  'recovery.save':z.strictObject({id,text:z.string().min(1)}),
  'recovery.clear':z.strictObject({id,revision:z.int().nonnegative().optional()}),
  'voice':z.strictObject({locale:id}),'voice.stop':z.strictObject({}),
};
export type Method=keyof typeof methods;
export const outgoing=z.discriminatedUnion('type',[
  z.strictObject({type:z.literal('call'),id,scope:id,method:z.enum(Object.keys(methods) as [Method,...Method[]]),input:z.unknown()}),
  z.strictObject({type:z.literal('abort'),id}),
  z.strictObject({type:z.literal('draft'),text:z.string(),revision:z.int().nonnegative()}),
  ...feedback.options,
  z.strictObject({type:z.literal('connected')}),
  z.strictObject({type:z.literal('component.error'),phase:z.enum(['compile','render']),detail:z.string().max(4096)}),
  z.strictObject({type:z.literal('content.height'),height:z.number().nonnegative()}),
  z.strictObject({type:z.literal('stage.escape')}),
  z.strictObject({type:z.literal('composer.anchor'),rect:z.strictObject({
    x:z.number().nonnegative(),y:z.number().nonnegative(),width:z.number().nonnegative(),height:z.number().nonnegative()
  }).nullable()}),
  z.strictObject({type:z.literal('frame-leaving')}),
]);
const bootLayout=z.discriminatedUnion('kind',[
  z.object({kind:z.literal('session'),layout:z.literal('fill')}),
  z.object({kind:z.literal('world'),layout:z.literal('autoHeight')}),
  z.object({kind:z.literal('plugin'),layout:z.enum(['fill','autoHeight'])}),
]);
export const incoming=z.discriminatedUnion('type',[
  ...control.options,
  z.strictObject({type:z.literal('success'),id,data:z.unknown()}),
  z.strictObject({type:z.literal('failure'),id,message:z.string(),uncertain:z.boolean().optional()}),
  z.strictObject({type:z.literal('progress'),id,event:id,data:z.unknown()}),
  eventEnvelope.extend({type:z.literal('notification')}),
  z.strictObject({type:z.literal('stage'),data:z.strictObject({view})}),
  z.strictObject({type:z.literal('init'),data:z.unknown().refine(value=>bootLayout.safeParse(value).success)}),
  z.strictObject({type:z.literal('surface'),locale:z.enum(['zh-CN','en','ja']),theme:theme.optional()}),
  z.strictObject({type:z.literal('disconnected')}),
]);
export type FrameRequest=z.infer<typeof outgoing>;
export type FrameReply=Exclude<z.infer<typeof incoming>,{type:'stage'}>|{type:'stage';data:StageUpdate};
