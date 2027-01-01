import {test} from 'node:test';
import assert from 'node:assert/strict';
import {cp,mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {emitResources} from './build-resources.mjs';

test('rejects incomplete or conflicting build inputs before publishing an index',async t=>{
  const root=await mkdtemp(join(tmpdir(),'sr-resources-'));
  t.after(()=>rm(root,{recursive:true,force:true}));
  const src=join(root,'input');
  await cp('distribution',src,{recursive:true});
  const path=join(src,'manifest.json'),original=await readFile(path,'utf8');
  for(const [name,mutate] of [
    ['missing-template',m=>m.builtin.templates=[]],
    ['duplicate-id',m=>m.builtin.themes.push(m.builtin.themes[0])],
    ['invalid-mode',m=>m.builtin.themes[0].defaultFor='light'],
    ['outside',m=>m.builtin.templates[0].source='../template.json'],
    ...JSON.parse(original).preinstall.plugins.flatMap((_,i)=>[
      ['wrong-origin-'+i,m=>m.preinstall.plugins[i].repository='example/other'],
      ['wrong-digest-'+i,m=>m.preinstall.plugins[i].sha256='0'.repeat(64)],
    ]),
  ]){
    const manifest=JSON.parse(original),output=join(root,name);
    mutate(manifest);
    await writeFile(path,JSON.stringify(manifest));
    await assert.rejects(emitResources(src,output),name);
    await assert.rejects(readFile(join(output,'index.json')),{code:'ENOENT'});
  }
});
