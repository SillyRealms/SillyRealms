import {readFileSync} from 'node:fs';
import {homedir} from 'node:os';
import {join,resolve} from 'node:path';
import {MacKeychainStore} from '../infra/credentials.js';
import {serve} from './embedded.js';

const webPort=Number(process.env.SR_WEB_PORT??45862),stagePort=Number(process.env.SR_STAGE_PORT??45863);
if(webPort===stagePort||![webPort,stagePort].every(port=>Number.isInteger(port)&&port>0&&port<=65535))throw Error('INVALID_WEB_PORTS');
const local=(port:number)=>'http://127.0.0.1:'+port;
const workspace=resolve(import.meta.dirname,'../../../..');
const root=process.env.SR_DATA_ROOT??join(homedir(),'.sillyrealms','data');
const {version}=JSON.parse(readFileSync(join(import.meta.dirname,'../bootstrap/build.json'),'utf8'));
const server=await serve({root,update:{build:{version,platform:'web'}},resources:join(workspace,'apps/web/dist'),progress:phase=>{if(process.argv.includes('--report-ready'))process.send?.({phase});},
  credentials:new MacKeychainStore(),webOrigin:local(webPort),stageOrigin:local(stagePort),webPort,stagePort,
  token:null,onLost(){process.exitCode=1;void server.close();}});
for(const signal of ['SIGINT','SIGTERM'])process.once(signal,()=>void server.close());
if(process.argv.includes('--report-ready') && process.send){
  // Let the CLI display the resolved settings without keeping the server alive after shutdown.
  process.once('disconnect',()=>void server.close());
  process.channel?.unref();
  process.send({url:local(webPort),root,checkingUpdates:true});
}else console.info(local(webPort));
