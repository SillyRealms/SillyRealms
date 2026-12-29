import {test} from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync,createHash,verify} from 'node:crypto';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {mkdtemp,writeFile,rm,readFile} from 'node:fs/promises';
import {load} from 'js-yaml';
import {signDraft} from './update-manifest.mjs';
import {verifyReceipt,sha256} from './receipt.mjs';
import {selectRun,verifyAssets} from './publish.mjs';

for(const beta of [true,false]){
  test('only signs a complete unified '+(beta?'beta':'stable')+' draft bound to actual asset digests',async t=>{
    const dir=await mkdtemp(join(tmpdir(),'sr-release-'));
    t.after(()=>rm(dir,{force:true,recursive:true}));
    const platform=beta?'android':'desktop';
    const version=beta?'0.1.2-beta':'0.1.2';
    const {privateKey,publicKey}=generateKeyPairSync('ec',{namedCurve:'prime256v1'});
    const assets=[];
    for(const suffix of ['android-arm64.apk','mac-arm64.dmg','mac-x64.dmg','win-x64.exe',...beta?[]:['mac-arm64.zip','mac-x64.zip']]){
      const name='SillyRealms-'+version+'-'+suffix;
      await writeFile(join(dir,name),name);
      assets.push({name,size:name.length,id:assets.length+1,state:'uploaded',digest:'sha256:'+createHash('sha256').update(name).digest('hex')});
    }
    const release={id:11,tag_name:'v'+version,prerelease:beta,body:'Changes',draft:true,assets};
    const input={dir,release,versionCode:5,commit:'a'.repeat(40),secret:privateKey.export({type:'pkcs8',format:'pem'}),
      publicKey:publicKey.export({type:'spki',format:'der'}).toString('base64')};
    const {manifest,signature}=await signDraft(input);
    assert(verify('sha256',Buffer.from(manifest),publicKey,Buffer.from(signature,'base64')));
    assert.equal(JSON.parse(manifest).targets.length,assets.length);
    assert.equal(JSON.parse(manifest).minSchema,10);
    assert.equal(JSON.parse(manifest).maxSchema,10);
    await assert.rejects(signDraft({...input,release:{...release,draft:false}}));
    await assert.rejects(signDraft({...input,release:{...release,assets:[]}}));
    const names=assets.map(asset=>asset.name);
    await verifyAssets(release,names,dir);
    await assert.rejects(verifyAssets(release,names.slice(1),dir));
    const other=generateKeyPairSync('ec',{namedCurve:'prime256v1'});
    await assert.rejects(signDraft({...input,secret:other.privateKey}),/does not match/);
    await writeFile(join(dir,assets[0].name),'tampered');
    await assert.rejects(verifyAssets(release,names,dir));
    await assert.rejects(signDraft(input));
    const source=await readFile('.github/workflows/'+platform+'.yml','utf8');
    const workflow=load(source);
    assert.equal(workflow.permissions.contents,'read');
    assert.doesNotMatch(source,/SR_UPDATE_SIGNING_KEY|SR_ANDROID_(?:KEY|STORE)|contents: write/);
    const steps=(workflow.jobs.build??workflow.jobs.desktop).steps;
    assert(steps.some(step=>step.run==='pnpm license:publish'));
    assert(steps.some(step=>step.run?.includes('tools/release/receipt.mjs')));
    assert(steps.at(-1).uses.startsWith('actions/upload-artifact@'));
    assert.deepEqual(workflow.on.push.tags,['v*']);
    if(platform==='android')assert.match(source,/app-direct-unsigned\.apk/);
  });
}

test('local signing rejects foreign builds, wrong public keys and altered bytes',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'sr-artifact-'));
  t.after(()=>rm(dir,{force:true,recursive:true}));
  const info={tag:'v0.1.1',commit:'a'.repeat(40),publicKey:'pinned'};
  const run={id:12,event:'push',head_branch:info.tag,head_sha:info.commit,conclusion:'success'};
  assert.equal(selectRun([run],info),'12');
  for(const fields of [{event:'pull_request'},{head_branch:'main'},{head_sha:'wrong'},{conclusion:'failure'}])
    assert.throws(()=>selectRun([{...run,...fields}],info));
  const name='unsigned.apk';
  await writeFile(join(dir,name),'installer');
  const files={[name]:await sha256(join(dir,name))};
  await writeFile(join(dir,'receipt.json'),JSON.stringify({...info,files}));
  await verifyReceipt(dir,[name],info);
  for(const data of [{tag:'v1.0.0'},{commit:'b'.repeat(40)},{publicKey:'replacement'}])
    await assert.rejects(verifyReceipt(dir,[name],{...info,...data}));
  await writeFile(join(dir,name),'tampered');
  await assert.rejects(verifyReceipt(dir,[name],info),/Digest mismatch/);
});
