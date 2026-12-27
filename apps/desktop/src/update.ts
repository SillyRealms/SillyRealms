import {app,autoUpdater,shell} from 'electron';
import {MacUpdater,NsisUpdater} from 'electron-updater';
import {createHash,createPublicKey,randomBytes,verify} from 'node:crypto';
import {createReadStream,readFileSync} from 'node:fs';
import {copyFile,mkdtemp,rm} from 'node:fs/promises';
import {dirname,join} from 'node:path';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {compareVersions,updateTarget,type InstallRequest,type UpdateBuild} from '@sillyrealms/contracts/app-update';

export function installedBuild():UpdateBuild{
  const platform=process.platform==='win32'?'win-x64':process.arch==='arm64'?'mac-arm64':'mac-x64';
  const version=app.getVersion();
  if(!app.isPackaged)return {platform,version};
  const {updateKey,manualUpdates}=JSON.parse(readFileSync(join(app.getAppPath(),'package.json'),'utf8'));
  return {version,platform,manual:!!manualUpdates,...updateKey&&{publicKey:updateKey}};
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
  const {schema,repository,version,tag,targets}=JSON.parse(manifest);
  const win=process.platform==='win32';
  if(schema!==2||repository!=='SillyRealms/SillyRealms'||tag!=='v'+version||compareVersions(version,build.version)<=0)
    throw Error('INVALID_VERSION');
  const {name,manual,appId}=updateTarget(build,version);
  const matches=targets.filter((x:{platform:string;name:string})=>x.platform===build.platform&&x.name===name);
  const target=matches[0];
  if(matches.length!==1||target.appId!==appId)throw Error('INVALID_TARGET');
  const path=join(dirname(root),'sr-update.bin');
  const {sha256,sha512,size}=await digest(path);
  if(target.sha256!==sha256||target.size!==size)throw Error('INVALID_DOWNLOAD');
  if(manual){
    // Keep OS prompts intact. Only open the verified installer on a second user action.
    const folder=await mkdtemp(join(app.getPath('temp'),'sr-installer-'));
    const installer=join(folder,name);
    try{
      await copyFile(path,installer);
      await rm(path,{force:true});
      if((await digest(installer)).sha256!==sha256||await shell.openPath(installer))throw Error('OPEN_FAILED');
      return;
    }catch(error){
      await rm(folder,{recursive:true,force:true});
      throw error;
    }
  }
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
