export type UpdateBuild = {
  version:string;
  platform:'web'|'mac-arm64'|'mac-x64'|'win-x64'|'android-arm64';
  versionCode?:number;
  publicKey?:string;
  manual?:boolean;
};
export type UpdateCandidate = {
  id:string; version:string; published:string; notes:string; size?:number; manual?:boolean;
};
export type UpdateView = {
  version:string;
  platform:UpdateBuild['platform'];
  installable:boolean;
  phase:'idle'|'checking'|'current'|'empty'|'available'|'downloading'|'downloaded'|'preparing'|'installing'|'failed';
  candidate?:UpdateCandidate;
  checkedAt?:number;
  retryAt?:number;
  error?:'network'|'denied'|'rate'|'invalid'|'changed'|'busy'|'install'|'space'|'backup';
  task?:string;
  received?:number;
};
export type InstallRequest = {
  type:'install'; task:string; manifest:string; signature:string;
};
export type InstallFailure = {type:'installFailed';task:string};

export const updateVersion=/^(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})(?:-beta(?:\.([1-9]\d{0,8}))?)?$/;

export function compareVersions(left:string,right:string){
  function parts(value:string){
    const match=updateVersion.exec(value);
    if(!match)throw Error('invalid');
    const rank=value.includes('-beta')?Number(match[4]??0):Number.MAX_SAFE_INTEGER;
    return [Number(match[1]),Number(match[2]),Number(match[3]),rank];
  }
  const a=parts(left),b=parts(right);
  for(let i=0;i<a.length;i++)if(a[i]!==b[i])return a[i]!-b[i]!;
  return 0;
}

// The server and desktop host derive the permitted handoff independently of the download URL.
export function updateTarget(build:UpdateBuild,version:string){
  const android=build.platform==='android-arm64';
  const manual=!android&&(!!build.manual||version.includes('-beta'));
  const ext=android?'apk':build.platform==='win-x64'?'exe':manual?'dmg':'zip';
  return {manual,name:'SillyRealms-'+version+'-'+build.platform+'.'+ext,
    appId:android?'com.sillyrealms.next':'com.sillyrealms.next.desktop'};
}
