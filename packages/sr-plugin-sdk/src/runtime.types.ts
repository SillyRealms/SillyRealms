import type {LifecycleHooks,PluginEntry,RunDataReader,RunDataAPI,HookEvents,PluginDataAPI} from './runtime.js';

type Assert<T extends true>=T;
type Context<K extends keyof LifecycleHooks>=Parameters<NonNullable<LifecycleHooks[K]>>[1];
type Phase<K extends 'variables'|'dynamicContext'>=Parameters<NonNullable<PluginEntry[K]>>[1];
type Temporary<K extends 'variables'|'dynamicContext'>=Extract<Phase<K>,{mode:'execute'}>['runData'];
export type PermissionChecks=[
  Assert<Extract<Context<'Stop'>,{sessionId:string}>['events'] extends HookEvents?true:false>,
  Assert<'agent' extends keyof Context<'Stop'>?false:true>,
  Assert<Exclude<keyof Context<'run.deleted'>,'sessionId'|'signal'|'pluginData'> extends never?true:false>,
  Assert<Context<'run.deleted'> extends {sessionId:string;signal:{aborted:boolean};pluginData:PluginDataAPI}?true:false>,
  Assert<Context<Exclude<keyof LifecycleHooks,'run.deleted'>> extends {pluginData:PluginDataAPI;runData:RunDataReader}?true:false>,
  Assert<Context<'Stop'> extends {mode:'run';runData:RunDataAPI}?true:false>,
  Assert<Extract<keyof Extract<Context<'PreModelRequest'>,{mode:'execute'}>['runData'],'set'|'delete'> extends never?true:false>,
  Assert<'agent' extends keyof Context<'run.completed'>?true:false>,
  Assert<Context<'run.completed'>['runData'] extends RunDataAPI?true:false>,
  Assert<Extract<Phase<'variables'>,{mode:'run'}>['runData'] extends RunDataAPI?true:false>,
  Assert<Temporary<'variables'> extends RunDataReader?true:false>,
  Assert<Extract<keyof Temporary<'variables'>,'set'|'delete'> extends never?true:false>,
  Assert<Extract<keyof Temporary<'dynamicContext'>,'set'|'delete'> extends never?true:false>
];
