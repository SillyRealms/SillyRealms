import {createHash,createPrivateKey,createPublicKey,sign,verify} from 'node:crypto';
import {createReadStream} from 'node:fs';
import {join} from 'node:path';
import assert from 'node:assert/strict';

export const repository='SillyRealms/SillyRealms';
const digest=text=>createHash('sha256').update(text).digest('hex');

export async function signDraft({release,commit,dir,versionCode,secret,publicKey}){
  const tag=release.tag_name;
  const match=/^(android-)?v(\d+\.\d+\.\d+)$/.exec(tag);
  assert(match&&release.draft&&!release.prerelease&&release.body?.trim(),'Expected a stable draft with release notes');
  assert.match(commit,/^[a-f0-9]{40}$/);
  const android=!!match[1],version=match[2];
  if(android)assert(Number.isSafeInteger(versionCode)&&versionCode>0,'Invalid APK versionCode');
  const targets=[];
  for(const platform of android?['android-arm64']:['win-x64','mac-x64','mac-arm64']){
    const ext=android?'apk':platform==='win-x64'?'exe':'zip';
    const name='SillyRealms-'+version+'-'+platform+'.'+ext;
    const matches=release.assets.filter(a=>a.name===name);
    assert.equal(matches.length,1,name);
    const {id,size,digest:remote,state}=matches[0];
    assert.equal(state,'uploaded');
    const hash=createHash('sha256');
    let length=0;
    for await(const chunk of createReadStream(join(dir,name))){hash.update(chunk);length+=chunk.length;}
    const sha256=hash.digest('hex');
    assert.equal(size,length);
    assert.equal(remote,'sha256:'+sha256,'Release asset digest mismatch: '+name);
    targets.push({platform,name,id,size,sha256,...android&&{versionCode}});
  }
  const manifest=JSON.stringify({schema:1,repository,channel:'stable',releaseId:release.id,tag,version,commit,
    appId:android?'com.sillyrealms.next':'com.sillyrealms.next.desktop',notesHash:digest(release.body),
    minVersion:'0.1.0',minSchema:8,maxSchema:8,targets})+'\n';
  const key=secret.type==='private'?secret:createPrivateKey(secret);
  assert.equal(key.asymmetricKeyDetails?.namedCurve,'prime256v1');
  const signature=sign('sha256',Buffer.from(manifest),key);
  assert(verify('sha256',Buffer.from(manifest),createPublicKey({key:Buffer.from(publicKey,'base64'),format:'der',type:'spki'}),signature),
    'Update signing key does not match pinned public key');
  return {manifest,signature:signature.toString('base64')};
}
