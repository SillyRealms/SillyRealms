import {expect,it,vi} from 'vitest';
import {initialize,execution} from './execution.js';
import type {Acquired} from './hooks.js';

it('projects a temporary identity even without a session or a working trace sink',()=>{
  const request=initialize({mode:'complete',input:{modelConfigId:'m',messages:[{role:'user',content:'private'}]}},vi.fn());
  const dispatch=vi.fn(),publish=vi.fn();
  const call=execution(request,{dispatch} as unknown as Acquired,new AbortController().signal,publish);
  call.start();
  call.hooks.beforeModelRequest!({phase:'initial',requestIndex:1,modelId:'model'});
  call.finish(undefined,{},Error('MODEL_FAILED'));
  expect(publish).not.toHaveBeenCalled();
  expect(dispatch.mock.calls.map(([name])=>name)).toEqual(['agentStarted','beforeModelRequest','agentFinished']);
  for(const [,param,context] of dispatch.mock.calls){
    expect(context).toEqual({executionId:request.meta.executionId,modelConfigId:'m',mode:'complete',caller:{type:'platform'}});
    expect(Object.keys(param)).not.toContain('executionId');
    expect(JSON.stringify(param)).not.toContain('private');
  }
  expect(dispatch.mock.calls.at(-1)![1]).toMatchObject({status:'failed',errorCode:'MODEL_FAILED'});
});
