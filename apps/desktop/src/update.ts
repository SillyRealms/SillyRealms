import {app,autoUpdater} from 'electron';
import {MacUpdater,NsisUpdater} from 'electron-updater';
import {createHash,createPublicKey,randomBytes,verify} from 'node:crypto';
import {createReadStream,readFileSync} from 'node:fs';
import {rm} from 'node:fs/promises';
import {dirname,join} from 'node:path';
import {createServer} from 'node:http';
import {once} from 'node:events';
import type {InstallRequest,UpdateBuild} from '@sillyrealms/contracts/app-update';

export function installedBuild():UpdateBuild{
  const platform=process.platform==='win32'?'win-x64':process.arch==='arm64'?'mac-arm64':'mac-x64';
  const version=app.getVersion();
  if(!app.isPackaged)return {platform,version};
  const {updateKey}=JSON.parse(readFileSync(join(app.getAppPath(),'package.json'),'utf8'));
  return {version,platform,...updateKey&&{publicKey:updateKey}};
}
function newer(next:string,current:string){
  if(!/^\d{1,9}\.\d{1,9}\.\d{1,9}$/.test(next))return false;
  const old=current.split('.').map(Number);
  for(const [i,n] of next.split('.').map(Number).entries())if(n!==old[i])return n>old[i]!;
  return false;
}
async function digest(path:string){
  const sha=createHash('sha256'),strong=createHash('sha512');
  let size=0;
  for await(const chunk of createReadStream(path)){sha.update(chunk);strong.update(chunk);size+=chunk.length;}
  return {sha256:sha.digest('hex'),sha512:strong.digest('base64'),size};
}

// Feed electron-updater just the already verified file. It must never resolve a repository-wide latest.
export async function prepareUpdate(root:string,{manifest,signature}:InstallRequest){
  const build=installedBuild();
  if(!app.isPackaged||!build.publicKey)throw Error('UPDATES_DISABLED');
  const key=createPublicKey({key:Buffer.from(build.publicKey,'base64'),format:'der',type:'spki'});
  if(!verify('sha256',Buffer.from(manifest),key,Buffer.from(signature,'base64')))throw Error('INVALID_SIGNATURE');
  const {version,targets,appId,channel}=JSON.parse(manifest);
  const win=process.platform==='win32';
  const name='SillyRealms-'+version+'-'+build.platform+(win?'.exe':'.zip');
  const target=targets.find((x:{platform:string})=>x.platform===build.platform);
  if(!newer(version,build.version)||appId!=='com.sillyrealms.next.desktop'||channel!=='stable'||target?.name!==name)
    throw Error('INVALID_TARGET');
  const path=join(dirname(root),'sr-update.bin');
  const {sha256,sha512,size}=await digest(path);
  if(target.sha256!==sha256||target.size!==size)throw Error('INVALID_DOWNLOAD');
  const prefix='/'+randomBytes(24).toString('hex')+'/';
  const feed=JSON.stringify({version,files:[{url:name,sha512,size}],path:name,sha512,releaseDate:new Date().toISOString()});
  const server=createServer((req,res)=>{
    const url=req.url?.split('?')[0];
    if(req.method==='GET'&&url===prefix+(win?'latest.yml':'latest-mac.yml'))return res.end(feed);
    if(req.method!=='GET'||url!==prefix+name)return res.writeHead(404).end();
    res.setHeader('Content-Length',size);
    createReadStream(path).on('error',()=>res.destroy()).pipe(res);
  });
  server.listen(0,'127.0.0.1');
  try{
    await once(server,'listening');
    const address=server.address();
    if(!address||typeof address==='string')throw Error('UPDATE_FEED_FAILED');
    const options={provider:'generic' as const,url:'http://127.0.0.1:'+address.port+prefix};
    const updater=win?new NsisUpdater(options):new MacUpdater(options);
    updater.autoDownload=false;
    updater.autoInstallOnAppQuit=false;
    updater.disableWebInstaller=true;
    updater.disableDifferentialDownload=true;
    updater.logger=null;
    updater.on('error',()=>{});
    const result=await updater.checkForUpdates();
    if(!result?.isUpdateAvailable||result.updateInfo.version!==version)throw Error('INVALID_UPDATE');
    const paths=await updater.downloadUpdate();
    if(updater instanceof NsisUpdater){
      const cached=paths[0];
      const config=JSON.parse(readFileSync(join(process.resourcesPath,'app-update.yml'),'utf8'));
      if(!cached||!config.publisherName?.length||(await digest(cached)).sha256!==sha256||
        await updater.verifyUpdateCodeSignature(config.publisherName,cached))throw Error('INVALID_INSTALLER');
      return ()=>updater.quitAndInstall(true,true);
    }
    // Stage with Squirrel while SR is still alive, so verification failures can return to Settings.
    const complete=once(autoUpdater,'update-downloaded',{signal:AbortSignal.timeout(120000)});
    autoUpdater.checkForUpdates();
    await complete;
    return ()=>updater.quitAndInstall();
  }finally{
    server.close();
    server.closeAllConnections();
    await rm(path,{force:true});
  }
}
