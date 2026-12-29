import type {LifecycleHooks,PluginEntry,RunDataReader,RunDataAPI,HookEvents,PluginDataAPI} from './runtime.js';

type Assert<T extends true>=T;
type Context<K extends keyof LifecycleHooks>=Parameters<NonNullable<LifecycleHooks[K]>>[1];
type Phase<K extends 'variables'|'dynamicContext'>=Parameters<NonNullable<PluginEntry[K]>>[1];
type Temporary<K extends 'variables'|'dynamicContext'>=Extract<Phase<K>,{mode:'execute'}>['runData'];
export type PermissionChecks=[
  Assert<'update' extends keyof Context<'runCompleted'>['state']?true:false>,
  Assert<'update' extends keyof Context<'runDeleted'>['state']?false:true>,
  Assert<'update' extends keyof Extract<Phase<'variables'>,{mode:'execute'}>['state']?false:true>,
  Assert<Extract<Context<'runSettled'>,{sessionId:string}>['events'] extends HookEvents?true:false>,
  Assert<'agent' extends keyof Context<'runSettled'>?false:true>,
  Assert<Exclude<keyof Context<'runDeleted'>,'sessionId'|'signal'|'pluginData'|'world'|'state'> extends never?true:false>,
  Assert<Context<'runDeleted'> extends {sessionId:string;signal:{aborted:boolean};pluginData:PluginDataAPI}?true:false>,
  Assert<Context<Exclude<keyof LifecycleHooks,'runDeleted'>> extends {pluginData:PluginDataAPI;runData:RunDataReader}?true:false>,
  Assert<Context<'runSettled'> extends {mode:'run';runData:RunDataAPI}?true:false>,
  Assert<Extract<keyof Extract<Context<'beforeModelRequest'>,{mode:'execute'}>['runData'],'set'|'delete'> extends never?true:false>,
  Assert<'agent' extends keyof Context<'runCompleted'>?true:false>,
  Assert<Context<'runCompleted'>['runData'] extends RunDataAPI?true:false>,
  Assert<Extract<Phase<'variables'>,{mode:'run'}>['runData'] extends RunDataAPI?true:false>,
  Assert<Temporary<'variables'> extends RunDataReader?true:false>,
  Assert<Extract<keyof Temporary<'variables'>,'set'|'delete'> extends never?true:false>,
  Assert<Extract<keyof Temporary<'dynamicContext'>,'set'|'delete'> extends never?true:false>
];
