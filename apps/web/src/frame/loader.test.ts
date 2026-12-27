import {expect,it} from 'vitest';
import type {SourceFile} from '@sillyrealms/contracts/frame';
import {loader} from './loader.js';

const source:SourceFile={id:'Demo',path:'Demo.tsx',files:{},scope:'demo',providerId:'demo/test',ownerKind:'plugin',ownerId:'demo/test'};

it('isolates cancellation during the first import and still validates later requests',async()=>{
  const instance=loader();
  instance.clear();
  const find=await instance.batch([],()=>[]);
  expect(find(source.providerId,source.id)).toBeUndefined();
  await expect(instance.load(source,[],AbortSignal.abort())).rejects.toMatchObject({name:'AbortError'});
  const controller=new AbortController();
  const first=instance.load(source,[],controller.signal);
  const second=instance.load(source,[]);
  controller.abort();
  await Promise.all([
    expect(first).rejects.toMatchObject({name:'AbortError'}),
    expect(second).rejects.toThrow('UNDECLARED_DEPENDENCY'),
  ]);
  instance.clear();
  await expect(instance.load({...source,flat:true},[])).rejects.toThrow('UNKNOWN_COMPONENT Demo');
});
