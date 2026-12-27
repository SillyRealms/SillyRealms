import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFile} from 'node:fs/promises';
import {notices} from './notices.mjs';
import {pendingRights,inputs} from './licensing.mjs';

test('all distribution inputs, including snapshots and loose files, need authorization',()=>{
  assert.deepEqual(inputs({
    builtin:{themes:[{source:'t'}],templates:[{source:'a.json'}]},
    preinstall:{plugins:[{source:'x.zip'}],worlds:[{source:'w'}]},
  }),['builtin/templates/a.json','builtin/themes/t','preinstall/plugins/x.zip','preinstall/worlds/w']);
  assert.throws(()=>pendingRights({w:'1'},{}),/rights.json/);
  assert.throws(()=>pendingRights({}, {w:{}}),/rights.json/);
  assert.throws(()=>pendingRights({w:'1'},{w:{status:'cleared',evidence:' '}}),/evidence/);
});

test('approval covers only the reviewed bytes and restricted inputs remain blocked',()=>{
  const reviewed={status:'cleared',evidence:'permission record',sha256:'1'};
  assert.deepEqual(pendingRights({w:'1'},{w:reviewed}),[]);
  assert.deepEqual(pendingRights({w:'1'},{w:reviewed},['w/file','w-old/file']),['w-old/file unreviewed source']);
  assert.deepEqual(pendingRights({w:'2'},{w:reviewed}),['w changed 2']);
  for(const status of ['pending','restricted']){
    assert.deepEqual(pendingRights({w:'1'},{w:{...reviewed,status}}),['w '+status+' 1']);
  }
});

test('the bundle separates official English SRCL, its Chinese translation and third-party notices',async()=>{
  const read=async file=>(await readFile(file,'utf8')).replaceAll('\r\n','\n').trim();
  const bundle=notices();
  const [english,translation,...pages]=bundle.split('\f');
  assert.equal(english.trim(),await read('LICENSE'));
  assert.match(english,/You may use SillyRealms for commercial purposes/);
  assert.match(english,/express written permission before commercially distributing or operating/);
  assert.match(english,/general-purpose platform for creating or playing AI-powered interactive content/);
  assert.match(english,/the English text governs/);
  assert.doesNotMatch(english,/\p{Script=Han}/u);
  assert.equal(translation.trim(),await read('LICENSE.zh-CN.md'));
  assert.match(translation,/以英文正式版 LICENSE 为准/);
  assert.match(translation,/允许将 SillyRealms 用于商业活动/);
  assert.match(translation,/创作或游玩 AI 互动内容的通用平台/);
  assert.match(translation,/商业发行或运营，须事先取得许可方的明确书面授权/);
  const rest=pages.join('\f');
  for(const name of ['contracts','sr-sdk','sr-plugin-sdk']){
    assert.ok(rest.includes('packages/'+name));
    assert.ok(rest.includes(await read('packages/'+name+'/LICENSE')));
  }
  for(const file of ['LICENSING.md','TRADEMARK.md','THIRD-PARTY-NOTICES.md'])assert.ok(rest.includes(await read(file)));
});
