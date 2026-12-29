import {createDefineRuntime,type RuntimePlugin,type PluginEntry} from './index.js';

const runtime={
  variables:['region','season'],dynamicContext:true,
  tools:[{name:'forecast',arguments:{place:'string',days:'number',rain:'boolean'}},{name:'now'}],
  hooks:['afterToolUse','runCompleted','runDeleted'],
} as const;
const defineRuntime=createDefineRuntime(runtime);
type Plugin=RuntimePlugin<typeof runtime>;

// The same signature can be imported by other files in the plugin.
function registerTools(plugin:Plugin){
  plugin.tool('forecast',async({place,days,rain},scope,ctx)=>{
    const wet:boolean=rain;
    const duration:number=days;
    if(ctx.mode==='execute'){
      // @ts-expect-error Temporary tools cannot write private data.
      ctx.pluginData.set;
    }
    return {text:[scope.mode,place.toUpperCase(),duration,wet].join(' ')};
  });
  plugin.tool('now',args=>{
    // @ts-expect-error A tool with no arguments cannot read forecast's arguments.
    args.place;
    return {text:'today'};
  });
}
export const direct:PluginEntry={
  hooks:{runCompleted(input,ctx){return ctx.agent.complete({instruction:input.assistantText});}},
};
export const entry:PluginEntry=defineRuntime(plugin=>{
  registerTools(plugin);
  plugin.variables(async(scope,ctx)=>({region:scope.input,season:ctx.sessionId}));
  plugin.dynamicContext(scope=>[{key:'place',title:'Place',content:scope.input,retention:'history'}]);
  plugin.hook('afterToolUse',(input,ctx)=>{
    input.toolRef.name;
    if(ctx.mode==='execute'){
      // @ts-expect-error Temporary hooks cannot write RunData.
      ctx.runData.set;
    }
  });
  plugin.hook('runCompleted',async(input,ctx)=>{
    await ctx.agent.complete({instruction:input.assistantText});
  });
  plugin.hook('runDeleted',(input,ctx)=>{
    input.sessionId;
    ctx.pluginData;
    // @ts-expect-error Deletion hooks cannot invoke the model.
    ctx.agent;
  });
});

export function checkDeclarations(plugin:Plugin){
  plugin.variables(()=>({}));
  plugin.variables(()=>({season:'夏季'}));
  plugin.variables(scope=>scope.input?{region:'海岛'}:{season:'夏季'});
  // @ts-expect-error Variables can contain only declared names.
  plugin.variables(()=>({season:'夏季',typo:'x'}));
  // @ts-expect-error The same check applies to asynchronous handlers.
  plugin.variables(async()=>({region:'海岛',other:1}));
  // @ts-expect-error Every possible result must be a subset of the declared names.
  plugin.variables(scope=>scope.input?{region:'海岛'}:{other:'夏季'});
  // @ts-expect-error Values must be JSON.
  plugin.variables(()=>({region:Symbol()}));
  // @ts-expect-error Unknown tool.
  plugin.tool('unknown',()=>({text:''}));
  // @ts-expect-error Argument types come from the individual tool.
  plugin.tool('forecast',({place})=>({text:place.toFixed()}));
  // @ts-expect-error Tool result text is required.
  plugin.tool('forecast',()=>({summary:'missing'}));
  // @ts-expect-error Valid but unsubscribed Hook.
  plugin.hook('beforeToolUse',()=>{});
  // @ts-expect-error The legacy Hook spelling is invalid.
  plugin.hook('run.completed',()=>{});
  // @ts-expect-error A context contributor cannot return a string.
  plugin.dynamicContext(()=>'invalid');
  // @ts-expect-error Registration must finish synchronously.
  defineRuntime(async()=>{});
  // @ts-expect-error The old Hook name cannot appear in the generated declaration either.
  createDefineRuntime({hooks:['run.completed']});
  // @ts-expect-error Unsupported argument kind.
  createDefineRuntime({tools:[{name:'forecast',arguments:{place:'array'}}]});
  createDefineRuntime({hooks:['runDeleted']})(limited=>{
    // @ts-expect-error No variables declared.
    limited.variables(()=>({}));
    // @ts-expect-error No dynamic context declared.
    limited.dynamicContext(()=>[]);
    // @ts-expect-error No tools declared.
    limited.tool('forecast',()=>({text:''}));
  });
}
