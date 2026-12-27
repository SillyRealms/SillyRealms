import type {CredentialStore} from '../infra/credentials.js';
import {compose} from './compose.js';
export {MacKeychainStore,type CredentialStore} from '../infra/credentials.js';
export {installChannel} from './upgrade.js';
export interface Launch {
  update?:import('../platform/app-update/index.js').UpdateHost;
  dataRoot:string;
  progress?:(phase:import('@sillyrealms/contracts/native').LaunchPhase)=>void;
  credentials:CredentialStore;
  webOrigin:string;
  stageOrigin:string;
  canAccessSession?:(id:string,request:Request)=>Promise<boolean>;
}
export interface Running {ready():void;fetch(request:Request):Promise<Response>;close():Promise<void>}
export function start(options:Launch):Promise<Running>{return compose(options);}
export {startEmbedded} from './embedded.js';
export {remoteVault} from './vault.js';
