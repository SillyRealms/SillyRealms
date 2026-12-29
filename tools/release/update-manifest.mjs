import {createHash,createPrivateKey,createPublicKey,sign,verify} from 'node:crypto';
import {createReadStream} from 'node:fs';
import {join} from 'node:path';
import assert from 'node:assert/strict';

export const repository='SillyRealms/SillyRealms';
const digest=text=>createHash('sha256').update(text).digest('hex');

export async function signDraft({release,commit,dir,versionCode,secret,publicKey}){
  const tag=release.tag_name;
  const match=/^v((?:0|[1-9]\d{0,8})\.(?:0|[1-9]\d{0,8})\.(?:0|[1-9]\d{0,8})(-beta)?)$/.exec(tag);
  assert(match&&release.draft&&release.prerelease===!!match[2]&&release.body?.trim(),'Expected matching release draft with notes');
  assert.match(commit,/^[a-f0-9]{40}$/);
  const version=match[1];
  assert(Number.isSafeInteger(versionCode)&&versionCode>0,'Invalid APK versionCode');
  const targets=[];
  const formats=['android-arm64.apk','win-x64.exe','mac-x64.dmg','mac-arm64.dmg'];
  if(!release.prerelease)formats.push('mac-x64.zip','mac-arm64.zip');
  for(const format of formats){
    const platform=format.split('.')[0];
    const android=platform==='android-arm64';
    const appId=android?'com.sillyrealms.next':'com.sillyrealms.next.desktop';
    const name='SillyRealms-'+version+'-'+format;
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
    targets.push({appId,platform,name,id,size,sha256,...android&&{versionCode}});
  }
  const manifest=JSON.stringify({schema:2,repository,releaseId:release.id,tag,version,commit,
    notesHash:digest(release.body),
    minVersion:'0.1.2-beta',minSchema:10,maxSchema:10,targets})+'\n';
  const key=secret.type==='private'?secret:createPrivateKey(secret);
  assert.equal(key.asymmetricKeyDetails?.namedCurve,'prime256v1');
  const signature=sign('sha256',Buffer.from(manifest),key);
  assert(verify('sha256',Buffer.from(manifest),createPublicKey({key:Buffer.from(publicKey,'base64'),format:'der',type:'spki'}),signature),
    'Update signing key does not match pinned public key');
  return {manifest,signature:signature.toString('base64')};
}
