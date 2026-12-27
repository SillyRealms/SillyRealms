import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {copyFile,mkdir,mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {homedir,tmpdir} from 'node:os';
import {join} from 'node:path';
import {parseArgs} from 'node:util';
import {checkLicenses} from './licensing.mjs';
import {publicKey,signApk,signingKey} from './local-keys.mjs';
import {sha256,verifyReceipt} from './receipt.mjs';
import {repository,signDraft} from './update-manifest.mjs';

const command=(exe,...args)=>execFileSync(exe,args,{encoding:'utf8',maxBuffer:8*1024*1024}).trim();
const gh=(...args)=>command('gh',...args);
const api=(path,...args)=>JSON.parse(gh('api','repos/'+repository+'/'+path,...args));
const repo=['-R',repository];
const betaVersion=/^\d+\.\d+\.\d+-beta(?:\.[1-9]\d*)?$/;
function draft(tag){
  const rows=JSON.parse(gh('api','--paginate','--slurp','repos/'+repository+'/releases?per_page=100')).flat()
    .filter(item=>item.tag_name===tag);
  assert(rows.length<=1&&rows.every(item=>item.draft),'Refusing to change a published release or duplicate drafts');
  return rows[0];
}
function checkTag({tag,commit}){
  assert.equal(api('commits/'+tag).sha,commit,'Remote tag must point at the checked-out commit');
}
export function selectRun(runs,{tag,commit}){
  const run=runs.find(row=>row.event==='push'&&row.head_sha===commit&&row.head_branch===tag);
  assert(run?.conclusion==='success'&&Number.isSafeInteger(run.id),'Waiting for a successful tag build for '+tag);
  return String(run.id);
}
async function download(dir,info){
  const {android,version,commit}=info;
  const workflow=android?'android':'desktop';
  const runs=api('actions/workflows/'+workflow+'.yml/runs?event=push&head_sha='+commit+'&per_page=100');
  const id=selectRun(runs.workflow_runs,info);
  const prefix='SillyRealms-'+version+'-';
  const names=[];
  const mac=arch=>betaVersion.test(version)?['mac-'+arch+'.dmg']:['mac-'+arch+'.zip','mac-'+arch+'.dmg'];
  const groups=android?{'android-arm64-ci':['android-arm64-unsigned.apk']}:{
    ['win32-x64-'+commit]:['win-x64.exe'],
    ['darwin-arm64-'+commit]:mac('arm64'),
    ['darwin-x64-'+commit]:mac('x64')};
  for(const [artifact,suffixes] of Object.entries(groups)){
    const dest=join(dir,artifact);
    gh('run','download',id,...repo,'--name','SillyRealms-'+artifact,'--dir',dest);
    const files=suffixes.map(suffix=>prefix+suffix);
    await verifyReceipt(dest,files,info);
    for(const file of files){
      await copyFile(join(dest,file),join(dir,file));
      names.push(file);
    }
  }
  if(!android)return {names};
  const tools=join(process.env.ANDROID_HOME||join(homedir(),'Library/Android/sdk'),'build-tools','35.0.0');
  const unsigned=join(dir,names[0]);
  const badging=command(join(tools,'aapt'),'dump','badging',unsigned);
  const apk=/^package: name='com\.sillyrealms\.next' versionCode='(\d+)' versionName='([^']+)'/.exec(badging);
  assert(apk&&apk[2]===version,'Unexpected Android identity');
  const name=prefix+'android-arm64.apk';
  signApk(tools,unsigned,join(dir,name));
  return {names:[name],versionCode:Number(apk[1])};
}

export async function verifyAssets(release,names,dir){
  assert.deepEqual(release.assets.map(asset=>asset.name).sort(),[...names].sort(),'Unexpected draft assets');
  for(const asset of release.assets){
    assert.equal(asset.state,'uploaded');
    assert.equal(asset.digest,'sha256:'+await sha256(join(dir,asset.name)),asset.name);
  }
}

async function prepare(dir,info,publish){
  const {tag,commit,version,publicKey}=info;
  const beta=betaVersion.test(version);
  const noteFile=join('docs/release',version+'.md');
  const notes=beta?(await readFile(noteFile,'utf8')).trim():undefined;
  const current=draft(tag);
  const {names}=await download(dir,info);
  const {names:apks,versionCode}=await download(dir,{...info,android:true});
  names.push(...apks);
  const sums=await Promise.all(names.sort().map(async name=>await sha256(join(dir,name))+'  '+name+'\n'));
  await writeFile(join(dir,'SHA256SUMS'),sums.join(''));
  names.push('SHA256SUMS');
  checkTag(info);
  if(!current){
    gh('release','create',tag,...repo,'--draft','--verify-tag',...(beta?['--notes-file',noteFile]:['--generate-notes']),
      '--title','SillyRealms '+version,...beta?['--prerelease']:[]);
  }
  const release=draft(tag);
  assert(release&&release.prerelease===beta&&(!current||release.id===current.id));
  if(beta){
    assert.equal(release.body.replaceAll('\r','').trim(),notes,'Beta release notes differ from the tagged source');
  }
  const read=()=>{
    const next=api('releases/'+release.id);
    assert(next.draft&&next.tag_name===tag&&next.body===release.body&&next.prerelease===beta,'Draft changed during signing');
    return next;
  };
  const upload=files=>gh('release','upload',tag,...repo,...files.map(name=>join(dir,name)));
  const missing=names.filter(name=>!release.assets.some(asset=>asset.name===name));
  if(missing.length)upload(missing);
  const staged=read();
  const proof=['sr-update.json','sr-update.sig'];
  await verifyAssets({...staged,assets:staged.assets.filter(asset=>!proof.includes(asset.name))},names,dir);
  const {manifest,signature}=await signDraft({release:staged,commit,dir,versionCode,secret:await signingKey(),publicKey});
  await writeFile(join(dir,proof[0]),manifest);
  await writeFile(join(dir,proof[1]),signature);
  // Replace only the two generated proofs on a re-run. Never overwrite a binary.
  for(const asset of read().assets)if(proof.includes(asset.name))gh('api','-X','DELETE','repos/'+repository+'/releases/assets/'+asset.id);
  upload(proof);
  names.push(...proof);
  const result=read();
  await verifyAssets(result,names,dir);
  for(const asset of staged.assets)if(!proof.includes(asset.name))
    assert.equal(result.assets.find(item=>item.name===asset.name)?.id,asset.id,'Asset replaced during signing');
  checkTag(info);
  const output=join('dist/release',version,'combined');
  await mkdir(output,{recursive:true});
  for(const name of names)await copyFile(join(dir,name),join(output,name));
  if(publish){
    const published=api('releases/'+release.id,'-X','PATCH','-F','draft=false');
    assert(!published.draft&&published.tag_name===tag);
    console.log('Published',published.html_url);
  }else console.log('Verified draft',result.html_url);
}

if(import.meta.main){
  const {positionals,values}=parseArgs({allowPositionals:true,options:{publish:{type:'boolean'}}});
  const [version]=positionals;
  assert(positionals.length===1&&/^(?:0|[1-9]\d{0,8})\.(?:0|[1-9]\d{0,8})\.(?:0|[1-9]\d{0,8})(?:-beta)?$/.test(version),
    'pnpm release X.Y.Z[-beta] [--publish]');
  assert(!process.env.CI,'Use the local signing machine');
  await checkLicenses({publish:true});
  assert(!command('git','status','--porcelain'),'Use a clean working tree at the release tag');
  const tag='v'+version;
  const info={version,tag,commit:command('git','rev-parse','HEAD'),publicKey:await publicKey()};
  assert.equal(gh('variable','get','SR_UPDATE_PUBLIC_KEY',...repo),info.publicKey,'Public key mismatch');
  checkTag(info);
  const dir=await mkdtemp(join(tmpdir(),'sr-release-'));
  try{await prepare(dir,info,values.publish);}
  finally{await rm(dir,{recursive:true,force:true});}
}
