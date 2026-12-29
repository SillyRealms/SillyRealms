import type {ToolDeclaration} from '@sillyrealms/contracts/plugin';
import type {PluginEntry,PluginTool} from './runtime.js';

type Hooks=NonNullable<PluginEntry['hooks']>;
type Tool=Pick<ToolDeclaration,'name'|'arguments'>;

/** The generated entry passes only the parts of manifest.runtime that describe handlers. */
export type RuntimeDeclaration=Readonly<{
  variables?:readonly string[];
  dynamicContext?:true;
  tools?:readonly Tool[];
  hooks?:readonly (keyof Hooks)[];
}>;

type Variables=NonNullable<PluginEntry['variables']>;
type KeysOfUnion<T>=T extends unknown?keyof T:never;
type DeclareVariables<Name extends string>=<Value extends ReturnType<Variables>>(
  handler:(...params:Parameters<Variables>)=>Value & (Exclude<KeysOfUnion<Awaited<Value>>,Name> extends never?unknown:never)
)=>void;
type Tools<R>=R extends {tools:readonly (infer T extends Tool)[]}?T:never;
type HookNames<R>=R extends {hooks:readonly (infer Name extends keyof Hooks)[]}?Name:never;
type Arguments<T extends Tool>=NonNullable<T['arguments']>;
type Primitive={string:string;number:number;boolean:boolean};
type ToolHandler<T extends Tool>=(
  args:{readonly [K in keyof Arguments<T>]:Primitive[Arguments<T>[K]]},
  scope:Parameters<PluginTool>[1],ctx:Parameters<PluginTool>[2]
)=>ReturnType<PluginTool>;

export type RuntimePlugin<R extends RuntimeDeclaration>=Readonly<{
  variables:R extends {variables:readonly (infer Name extends string)[]}?DeclareVariables<Name>:never;
  dynamicContext:R extends {dynamicContext:true}?(handler:NonNullable<PluginEntry['dynamicContext']>)=>void:never;
  tool<Name extends Tools<R>['name']>(name:Name,handler:ToolHandler<Extract<Tools<R>,{name:Name}>>):void;
  hook<Name extends HookNames<R>>(name:Name,handler:NonNullable<Hooks[Name]>):void;
}>;
// A callback typed just as () => void also accepts async functions in TypeScript.
export type DefineRuntime<R extends RuntimeDeclaration>=<T>(
  setup:(plugin:RuntimePlugin<R>)=>T & ([T] extends [void]?unknown:never)
)=>PluginEntry;

/** Every evaluation builds a new ordinary PluginEntry. No handler is called during setup. */
export function createDefineRuntime<const R extends RuntimeDeclaration>(runtime:R):DefineRuntime<R>{
  const declared=new Map<string,string>();
  function declare(key:string,path:string){
    if(declared.has(key))throw Error('Duplicate declaration '+key+' at manifest.json: runtime.'+path);
    declared.set(key,path);
  }
  if(runtime.variables?.length)declare('variables','variables');
  if(runtime.dynamicContext)declare('dynamicContext','dynamicContext');
  runtime.tools?.forEach(({name},index)=>declare('tools.'+name,'tools['+index+'].name'));
  runtime.hooks?.forEach((name,index)=>declare('hooks.'+name,'hooks['+index+']'));

  return setup=>{
    const pending=new Map(declared);
    const entry:PluginEntry={};
    let open=true;
    function bind(key:string,handler:unknown){
      const path=declared.get(key);
      const location=key+' at manifest.json: runtime.'+(path??key.split('.')[0]);
      if(!open)throw Error('Setup is closed. Cannot bind '+location);
      if(!path)throw Error('Undeclared handler '+location);
      if(typeof handler!=='function')throw Error('Expected a function for '+location);
      if(!pending.delete(key))throw Error('Duplicate handler '+location);
    }
    const plugin=Object.freeze({
      variables(handler:Variables){
        bind('variables',handler);
        entry.variables=handler;
      },
      dynamicContext(handler:NonNullable<PluginEntry['dynamicContext']>){
        bind('dynamicContext',handler);
        entry.dynamicContext=handler;
      },
      tool(name:string,handler:PluginTool){
        if(typeof name!=='string')throw Error('Expected a tool name at manifest.json: runtime.tools');
        bind('tools.'+name,handler);
        Object.assign(entry.tools??=Object.create(null),{[name]:handler});
      },
      hook(name:keyof Hooks,handler:Hooks[keyof Hooks]){
        if(typeof name!=='string')throw Error('Expected a Hook name at manifest.json: runtime.hooks');
        bind('hooks.'+name,handler);
        Object.assign(entry.hooks??=Object.create(null),{[name]:handler});
      },
    });
    try{
      const result:unknown=setup(plugin as RuntimePlugin<R>);
      if(result!==undefined){
        // A rejected async setup must not leak an unhandled rejection after we reject the entry.
        if(result instanceof Promise)void result.catch(()=>{});
        throw Error('Runtime setup must be synchronous and return nothing');
      }
    }finally{
      open=false;
    }
    for(const [key,path] of pending)throw Error('Missing handler '+key+' at manifest.json: runtime.'+path);
    return entry;
  };
}
