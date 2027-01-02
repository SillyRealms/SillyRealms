import {createDefineRuntime,type RuntimePlugin,type PluginEntry,type RunSnapshot} from './index.js';

const runtime={
  variables:['region','season'],dynamicContext:true,
  tools:[{name:'forecast',arguments:{place:'string',days:'number',rain:'boolean'}},{name:'now'}],
  hooks:['afterModelRequest','agentFinished','runDeleted'],
} as const;
const defineRuntime=createDefineRuntime(runtime);
type Plugin=RuntimePlugin<typeof runtime>;

// The same signature can be imported by other files in the plugin.
function registerTools(plugin:Plugin){
  plugin.tool('forecast',async({place,days,rain},scope,ctx)=>{
    const wet:boolean=rain;
    const duration:number=days;
    if(scope.mode==='complete'){
      // @ts-expect-error No implicit preset for complete.
      scope.definition;
    }
    if(ctx.mode==='complete'){
      // @ts-expect-error No thread history is available on direct completion.
      ctx.history;
    }
    if(ctx.mode!=='run'){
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
  hooks:{agentFinished(param,ctx){return [ctx.execution.mode,param.status];}},
};
export const entry:PluginEntry=defineRuntime(plugin=>{
  registerTools(plugin);
  plugin.variables(async(scope,ctx)=>({region:scope.input,season:ctx.sessionId}));
  plugin.dynamicContext(scope=>[{key:'place',title:'Place',content:scope.input,retention:'history'}]);
  plugin.hook('afterModelRequest',(param,ctx)=>{
    param.requestIndex;
    // @ts-expect-error Execution identity belongs to the second argument.
    param.executionId;
    // @ts-expect-error A session or writable target may be absent.
    ctx.runData.set;
  });
  plugin.hook('agentFinished',async(param,ctx)=>{
    // @ts-expect-error No server-side Agent invocation.
    ctx.agent;
    if(ctx.execution.mode==='run'&&param.status==='completed'&&param.text!==undefined){
      if(ctx.state){
        const latest:RunSnapshot|null=await ctx.state.latestRunSnapshot();
        if(latest)await ctx.state.previousRunSnapshot({runId:latest.runId,threadId:latest.threadId});
        // @ts-expect-error Previous snapshots require an explicit anchor run.
        await ctx.state.previousRunSnapshot({});
      }
      if(ctx.runData&&'set' in ctx.runData)await ctx.runData.set({key:'result',value:param.text});
    }
  });
  plugin.hook('runDeleted',(param,ctx)=>{
    param.sessionId;
    ctx.pluginData;
    // @ts-expect-error No Agent execution is created for an independent deletion.
    ctx.execution;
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
  plugin.tool('forecast',()=>({data:{missing:true}}));
  // @ts-expect-error Valid but unsubscribed Hook.
  plugin.hook('beforeModelRequest',()=>{});
  // @ts-expect-error The legacy Hook spelling is invalid.
  plugin.hook('run.completed',()=>{});
  // @ts-expect-error A context contributor cannot return a string.
  plugin.dynamicContext(()=>'invalid');
  // @ts-expect-error Registration must finish synchronously.
  defineRuntime(async()=>{});
  // @ts-expect-error Tools run without lifecycle handlers.
  createDefineRuntime({hooks:['beforeToolUse']});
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
