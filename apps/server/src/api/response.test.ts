import {expect,it} from 'vitest';
import {failure} from './response.js';

it('reports a declared handler and manifest location without returning guest error details',()=>{
  const code='PLUGIN_DECLARATION_MISMATCH';
  const field='demo/weather.manifest.json.runtime.hooks.1';
  const issue=Object.assign(Error(code),{
    packageField:field,exportName:'hooks.agentFinished',reason:'missing',stack:'private stack',cause:'private cause',
  });
  expect(failure(issue)).toEqual({status:400,body:{
    success:false,errorCode:code,errorMessage:code+' · '+field+' · hooks.agentFinished · missing',data:null,
  }});
  for(const invalid of [{exportName:'unsafe\nheader'},{exportName:'x'.repeat(201)},{reason:'private message'}]){
    expect(failure(Object.assign(Error(code),issue,invalid)).body.errorMessage).toBe(code+' · '+field);
  }
});
