export type UpdateBuild = {
  version:string;
  platform:'web'|'mac-arm64'|'mac-x64'|'win-x64'|'android-arm64';
  versionCode?:number;
  publicKey?:string;
};
export type UpdateCandidate = {
  id:string; version:string; published:string; notes:string; size?:number;
};
export type UpdateView = {
  version:string;
  platform:UpdateBuild['platform'];
  installable:boolean;
  phase:'idle'|'checking'|'current'|'empty'|'available'|'downloading'|'preparing'|'installing'|'failed';
  candidate?:UpdateCandidate;
  error?:'network'|'rate'|'invalid'|'changed'|'busy'|'install'|'space'|'backup';
  task?:string;
  received?:number;
};
export type InstallRequest = {
  type:'install'; task:string; manifest:string; signature:string;
};
export type InstallFailure = {type:'installFailed';task:string};
