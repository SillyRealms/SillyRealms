import {parentPort,workerData} from 'node:worker_threads';
import {getQuickJS} from 'quickjs-emscripten';

const engine=await getQuickJS();
const vm=engine.newContext(),runtime=vm.runtime;
runtime.setMemoryLimit(48*1024*1024);
runtime.setMaxStackSize(512*1024);
let deadline=performance.now()+1000;
runtime.setInterruptHandler(()=>performance.now()>deadline);

function post(kind,value){
  if(vm.typeof(value)!=='string')throw Error('SCRIPT_OUTPUT');
  const json=vm.getString(value);
  if(workerData.maxMessageBytes&&Buffer.byteLength(json)>workerData.maxMessageBytes){
    parentPort.postMessage({kind:'overflow'});
    return;
  }
  parentPort.postMessage({kind,json});
}
function emit(name,fn) {
  const handle=vm.newFunction(name,fn);
  vm.setProp(vm.global,name,handle);
  handle.dispose();
}
const fail=()=>parentPort.postMessage({kind:'failed'});
emit('rpc',v=>post('rpc',v));
emit('finish',v=>post('result',v));
emit('exception',v=>post('exception',v));
emit('fail',fail);

// Keep all capabilities within the closure. The guest only receives the selected methods.
const bootstrap=`((rpc,finish,exception,fail)=>{
  delete globalThis.rpc; delete globalThis.finish; delete globalThis.exception; delete globalThis.fail;
  const parse=JSON.parse, stringify=JSON.stringify;
  const ownKeys=Reflect.ownKeys, descriptorOf=Object.getOwnPropertyDescriptor, hasOwn=Object.hasOwn;
  const prototypeOf=Object.getPrototypeOf, plain=Object.prototype, isArray=Array.isArray;
  const slice=Function.prototype.call.bind(String.prototype.slice);
  function report(error,limits){
    // Never serialize the thrown object or run its toJSON method.
    const detail={__proto__:null,name:'Error',message:'SCRIPT_FAILED'};
    try {
      const message=typeof error==='string'?error:error?.message;
      if(typeof message==='string')detail.message=slice(message,0,limits.message);
      const name=error?.name;
      if(typeof name==='string')detail.name=slice(name,0,limits.name);
      const stack=error?.stack;
      if(typeof stack==='string')detail.stack=slice(stack,0,limits.stack);
    }catch{}
    exception(stringify(detail));
  }
  const pending=new Map();
  let sequence=0;
  const finite=Number.isFinite;
  function jsonValue(key,value){
    if(typeof value==='undefined'||typeof value==='function'||typeof value==='symbol'||
      typeof value==='number'&&!finite(value))throw Error('OPERATION_REJECTED');
    return value;
  }
  function port(name,strict){
    return args=>new Promise((resolve,reject)=>{
      const id=sequence+1;
      const packet=stringify({name,id,args:args??null},strict?jsonValue:undefined);
      sequence=id;
      pending.set(id,{resolve,reject});
      rpc(packet);
    });
  }
  function freeze(x){
    if(x&&typeof x==='object'){
      for(const child of Object.values(x))freeze(child);
      Object.freeze(x);
    }
    return x;
  }
  // Avoid getters or toJSON hiding a non-JSON value at the worker boundary.
  function property(x,key){
    const descriptor=descriptorOf(x,key);
    if(typeof key!=='string'||!descriptor?.enumerable||!hasOwn(descriptor,'value'))throw Error();
    return descriptor.value;
  }
  function validateVariables(x,seen=new Set()){
    if(x===null||typeof x!=='object')return jsonValue('',x);
    if(seen.has(x))throw Error();
    seen.add(x);
    const array=isArray(x);
    if(!array&&!record(x))throw Error();
    const keys=ownKeys(x);
    if(array&&keys.length!==x.length+1)throw Error();
    for(const key of keys){
      if(array&&key==='length')continue;
      if(array&&!/^(0|[1-9][0-9]*)$/.test(key)||['constructor','prototype','__proto__'].includes(key))throw Error();
      validateVariables(property(x,key),seen);
    }
    seen.delete(x);
  }
  function record(x){
    if(!x||typeof x!=='object'||isArray(x))return false;
    const prototype=prototypeOf(x);
    return prototype===plain||prototype===null;
  }
  // Only names and callable flags cross the boundary. Never invoke exports or accessors.
  function inspect(entry,group=false){
    if(!record(entry))return null;
    const declared={__proto__:null};
    const keys=ownKeys(entry);
    for(let i=0;i<keys.length;i++){
      const key=keys[i];
      if(typeof key!=='string')return null;
      const descriptor=descriptorOf(entry,key);
      const value=descriptor?.enumerable&&hasOwn(descriptor,'value')?descriptor.value:undefined;
      declared[key]=!group&&(key==='tools'||key==='hooks')?inspect(value,true):typeof value==='function';
    }
    return declared;
  }
  async function start(entry,input){
    const {path,args,context,methods,strictPortArgs,errorLimits}=parse(input);
    if(path.length===0)return finish(stringify(inspect(entry)));
    const ctx={...context,signal:{aborted:false,throwIfAborted(){}}};
    for(const name of methods){
      const [group,operation]=name.split('.');
      const invoke=port(name,strictPortArgs);
      const api=ctx[group]??={};
      if(name==='state.query')api[operation]=(target,paths)=>invoke(paths===undefined?{target}:{target,paths});
      else if(name==='state.update')api[operation]=(target,updates)=>invoke({target,updates});
      else if(name==='state.latestRunSnapshot')api[operation]=(options={})=>invoke(options);
      else api[operation]=invoke;
    }
    let handler=entry;
    for(const key of path)handler=property(handler,key);
    let value;
    try {value=await handler(...freeze(args),freeze(ctx));}
    catch(error){return errorLimits?report(error,errorLimits):fail();}
    if(pending.size)throw Error();
    if(path[0]==='variables')validateVariables(value);
    finish(stringify(path[0]==='hooks'?null:value??null));
  }
  return (entry,json,setupFailed)=>{
    if(setupFailed){
      // Do not dump a guest exception, read its stack or invoke a message getter.
      if(!entry||typeof entry!=='object')return fail();
      const descriptor=descriptorOf(entry,'message');
      const message=descriptor&&hasOwn(descriptor,'value')?descriptor.value:undefined;
      if(typeof message!=='string'||message.length>512)return fail();
      return exception(stringify({__proto__:null,name:'SetupError',message}));
    }
    if(entry!==null)return void start(entry,json).catch(()=>fail());
    const {id,ok,value}=parse(json);
    const pair=pending.get(id);pending.delete(id);
    if(ok)pair.resolve(value);else pair.reject(Error('OPERATION_REJECTED'));
  };
})(rpc,finish,exception,fail)`;
const dispatch=vm.unwrapResult(vm.evalCode(bootstrap));
function step(entry,json){
  deadline=performance.now()+1000;
  const input=vm.newString(json);
  try{
    vm.unwrapResult(vm.callFunction(dispatch,vm.undefined,entry,input)).dispose();
    for(;;){
      if(performance.now()>deadline)throw Error('SCRIPT_TIMEOUT');
      const result=runtime.executePendingJobs(32);
      if(result.error){result.error.dispose();throw Error('SCRIPT_FAILED');}
      if(!result.value)break;
    }
  }catch{fail();}
  finally{input.dispose();}
}
parentPort.on('message',json=>step(vm.null,json));
try {
  const result=vm.evalCode('"use strict";(\n'+workerData.source+'\n)','entry.js');
  if(result.error){
    try{
      if(JSON.parse(workerData.input).path.length)fail();
      else vm.unwrapResult(vm.callFunction(dispatch,vm.undefined,result.error,vm.undefined,vm.true)).dispose();
    }finally{result.error.dispose();}
  }else{
    step(result.value,workerData.input);
    result.value.dispose();
  }
}catch{fail();}
