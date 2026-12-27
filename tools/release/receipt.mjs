import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createReadStream} from 'node:fs';
import {lstat,readFile,readdir,writeFile} from 'node:fs/promises';
import {join} from 'node:path';

export async function sha256(path){
  assert((await lstat(path)).isFile(),'Release input must be a regular file');
  const hash=createHash('sha256');
  for await(const chunk of createReadStream(path))hash.update(chunk);
  return hash.digest('hex');
}
export async function verifyReceipt(dir,names,{tag,commit,publicKey}){
  const path=join(dir,'receipt.json');
  assert((await lstat(path)).isFile());
  const data=JSON.parse(await readFile(path,'utf8'));
  assert.equal(data.tag,tag,'Wrong tag');
  assert.equal(data.commit,commit,'Wrong commit');
  assert.equal(data.publicKey,publicKey,'Wrong OTA public key');
  assert.deepEqual(Object.keys(data.files).sort(),[...names].sort(),'Unexpected package set');
  for(const name of names)assert.equal(await sha256(join(dir,name)),data.files[name],'Digest mismatch for '+name);
}
if(import.meta.main){
  const dir=process.argv[2];
  const {GITHUB_REF_NAME:tag,GITHUB_SHA:commit,SR_UPDATE_PUBLIC_KEY:publicKey}=process.env;
  assert(tag&&commit&&publicKey);
  const files={};
  for(const name of await readdir(dir))if(/\.(apk|exe|zip|dmg)$/.test(name))files[name]=await sha256(join(dir,name));
  assert(Object.keys(files).length);
  await writeFile(join(dir,'receipt.json'),JSON.stringify({tag,commit,publicKey,files}));
}
