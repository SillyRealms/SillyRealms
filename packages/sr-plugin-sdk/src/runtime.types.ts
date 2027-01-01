import type {LifecycleHooks,PluginEntry,RunDataReader,RunDataAPI,HookEvents,PluginDataAPI,AgentExecution} from './runtime.js';

type Assert<T extends true>=T;
type Context<K extends keyof LifecycleHooks>=Parameters<NonNullable<LifecycleHooks[K]>>[1];
type Phase<K extends 'variables'|'dynamicContext'>=Parameters<NonNullable<PluginEntry[K]>>[1];
type Temporary<K extends 'variables'|'dynamicContext'>=Extract<Phase<K>,{mode:'execute'}>['runData'];
type ExecutionContext=Context<Exclude<keyof LifecycleHooks,'runDeleted'>>;
type Complete=Extract<ExecutionContext,{execution:{mode:'complete'}}>;
type Execute=Extract<ExecutionContext,{execution:{mode:'execute'}}>;
type Success=Extract<Context<'agentFinished'>,{runData:RunDataAPI}>;
export type PermissionChecks=[
  Assert<ExecutionContext extends {execution:AgentExecution;pluginData:PluginDataAPI}?true:false>,
  Assert<'agent' extends keyof ExecutionContext?false:true>,
  Assert<Extract<ExecutionContext,{sessionId:string}>['events'] extends HookEvents?true:false>,
  Assert<NonNullable<Complete['runData']> extends never?true:false>,
  Assert<'update' extends keyof NonNullable<Complete['state']>?false:true>,
  Assert<'set' extends keyof NonNullable<Execute['runData']>?false:true>,
  Assert<Success['execution']['mode'] extends 'run'?true:false>,
  Assert<'update' extends keyof NonNullable<Success['state']>?true:false>,
  Assert<'update' extends keyof NonNullable<Context<'runDeleted'>['state']>?false:true>,
  Assert<Exclude<keyof Context<'runDeleted'>,'sessionId'|'signal'|'pluginData'|'world'|'state'> extends never?true:false>,
  Assert<Context<'runDeleted'> extends {sessionId:string;signal:{aborted:boolean};pluginData:PluginDataAPI}?true:false>,
  Assert<Context<'runAccepted'>['runData'] extends RunDataAPI?true:false>,
  Assert<'update' extends keyof NonNullable<Extract<Phase<'variables'>,{mode:'execute'}>['state']>?false:true>,
  Assert<Extract<Phase<'variables'>,{mode:'run'}>['runData'] extends RunDataAPI?true:false>,
  Assert<Temporary<'variables'> extends RunDataReader?true:false>,
  Assert<Extract<keyof Temporary<'variables'>,'set'|'delete'> extends never?true:false>,
  Assert<Extract<keyof Temporary<'dynamicContext'>,'set'|'delete'> extends never?true:false>
];
