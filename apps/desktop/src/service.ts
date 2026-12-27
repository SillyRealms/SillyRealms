import {installChannel,startEmbedded,remoteVault,MacKeychainStore} from '@sillyrealms/server';
import type {Control,Boot} from '@sillyrealms/contracts/native';
type Settings=Boot & {parentPid:number};
const parent = process.parentPort;
const updates=installChannel(call=>parent.postMessage(call));
const vault = remoteVault(call => parent.postMessage(call));
async function start(settings:Settings) {
  const server=await startEmbedded(settings,process.platform==='win32'?vault.store:new MacKeychainStore(),()=>void stop(1),updates.install,phase=>parent.postMessage({type:'progress',phase}));
  return server.close;
}
let startup: ReturnType<typeof start> | undefined;
let stopping = false;
async function stop(code: number) {
  if (stopping) return;
  stopping = true;
  try { await (await startup)?.(); } catch { code = 1; }
  process.exit(code);
}

parent.on('message', ({ data }: { data: Control & {parentPid:number} }) => {
  if(data.type==='installerOpened')return updates.opened(data.task);
  if(data.type==='installFailed')return updates.failed(data);
  if (data.type === 'result') return vault.receive(data);
  if (data.type === 'stop') return void stop(0);
  if (data.type !== 'start' || startup) return;
  setInterval(() => {
    try { process.kill(data.parentPid, 0); } catch { void stop(1); }
  }, 2000).unref();
  startup = start(data);
  void startup.then(() => {
    if (!stopping) parent.postMessage({ type: 'ready' });
  }, error => {
    parent.postMessage({ type: 'error', message: error instanceof Error ? error.message : '服务初始化失败' });
    void stop(1);
  });
});
