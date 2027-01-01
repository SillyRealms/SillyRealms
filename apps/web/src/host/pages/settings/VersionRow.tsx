import {useEffect,useState} from 'react';
import {useTranslation} from 'react-i18next';
import {useManagement} from '../../controls/management/ManagementData.js';
import {useRetryTime} from '../../controls/management/data.js';
import {formatDate} from '../../../ui/i18n/format.js';
import {Modal} from '../../../ui/components/ui/Modal.js';
import {Button} from '../../../ui/components/ui/Button.js';
import {Panel} from '../../../ui/components/ui/Field.js';
import styles from './VersionRow.module.css';

function Notes({text}:{text:string}){
  const blocks:React.ReactNode[]=[];
  let items:string[]=[];
  function flush(){
    if(items.length)blocks.push(<ul key={blocks.length}>{items.map((line,i)=><li key={i}>{line}</li>)}</ul>);
    items=[];
  }
  for(const line of text.trim().split(/\r?\n/).map(s=>s.trim())){
    if(/^[-*+] /.test(line)){items.push(line.slice(2));continue;}
    flush();
    if(/^#{1,6} /.test(line))blocks.push(<h3 key={blocks.length}>{line.replace(/^#+ /,'')}</h3>);
    else if(line)blocks.push(<p key={blocks.length}>{line}</p>);
  }
  flush();
  return <div className={styles.notes}>{blocks}</div>;
}
function mb(bytes:number){return (bytes/1024/1024).toFixed(1)+' MB';}
export function VersionRow({busy}:{busy:boolean}){
  const {t,i18n}=useTranslation('settings');
  const {updates}=useManagement();
  const {view,offline,manual,posting}=updates;
  const [opened,setOpened]=useState<string>();
  const target=view?.candidate;
  const phase=view?.phase;
  const active=!!view?.task;
  const locked=phase==='preparing'||phase==='installing';
  const checking=phase==='checking';
  const downloaded=phase==='downloaded';
  const open=!!target&&(opened===target.id||active);
  useEffect(()=>{if(!target||target.id!==opened)setOpened(undefined);},[target?.id,opened]);
  const retryTime=useRetryTime(view?.installable?view.retryAt:undefined);
  const rate=retryTime&&t('common:githubRetryAt',{time:retryTime});
  const error=offline?t('updateErrors.network'):view?.error&&!(view.error==='rate'&&view.retryAt)?t('updateErrors.'+view.error):'';
  const checkedAt=view?.checkedAt;
  const detail=!view?.installable?t(view?.platform==='web'?'updateWeb':'updateInternal'):
    busy?t('updateErrors.busy'):target?.manual?t('manualInstaller'):t(view.platform==='android-arm64'?'updateAndroid':'updateDesktop');
  const date=target&&Number.isFinite(Date.parse(target.published))?
    new Date(target.published).toLocaleDateString(i18n.language,{year:'numeric',month:'short',day:'numeric'}):'';
  const close=async()=>{
    if(locked||posting)return;
    if(view?.task){
      const result=await updates.cancel(view.task);
      if(!result||result.task)return;
    }
    setOpened(undefined);
  };
  useEffect(()=>{
    if(!open||view?.platform!=='android-arm64')return;
    function back(event:Event){event.preventDefault();void close();}
    window.addEventListener('sr-update-back',back);
    return ()=>window.removeEventListener('sr-update-back',back);
  });
  return <Panel className="settings-group">
    <div className={styles.row}>
      <strong>{t('versionLabel')}</strong>
      <span className={styles.number}>{view?'v'+view.version:'—'}</span>
      {target&&<Button variant="secondary" size="compact" className={styles.badge} aria-haspopup="dialog"
        onClick={()=>setOpened(target.id)}>{t('newVersion')}</Button>}
      {view?.installable&&<Button variant="text" size="compact" className={styles.check} disabled={active||posting||checking||!!retryTime}
        loading={checking||posting&&!active} onClick={()=>void updates.check()}>{t('checkUpdates')}</Button>}
    </div>
    <div role="status" className={styles.status}>
      {error||manual&&!posting&&(phase==='current'?t('upToDate'):phase==='empty'?t('noRelease'):'')}
      {rate&&<div>{rate}</div>}
      {checkedAt!==undefined&&<div>{t('common:lastChecked',{time:formatDate(checkedAt,{dateStyle:'short',timeStyle:'short'})})}</div>}
    </div>
    {open&&target&&<Modal title={'SillyRealms v'+target.version} showCloseButton={false} mobileSheet
      onBeforeClose={()=>{if(active){void close();return false;}return !posting;}}
      onClose={()=>setOpened(undefined)} footer={<div className={styles.actions}>
        <Button variant="secondary" disabled={locked||posting} onClick={()=>void close()}>{t('updateLater')}</Button>
        <Button variant="primary" disabled={!view?.installable||active||busy||posting||checking||!!retryTime}
          loading={posting||active} onClick={()=>void updates.upgrade(target.id,downloaded).then(result=>{
            if(downloaded&&result?.task)setOpened(undefined);
          })}>{t(downloaded?'openInstaller':target.manual?'downloadInstaller':'upgradeNow')}</Button>
      </div>}>
      <div className={styles.meta}>{[date,target.size&&mb(target.size)].filter(Boolean).join('  ·  ')}</div>
      <Notes text={target.notes.trim()||t('noNotes')}/>
      <div className={styles.hint} role="status">
        {active&&target.size&&<progress value={view?.received??0} max={target.size} aria-label={t('downloading')}/>}
        {active?phase==='downloading'?t('downloading')+' '+mb(view?.received??0)+' / '+mb(target.size??0)+' · '+t('cancelHint'):
          t(phase==='preparing'?'preparingUpdate':'installingUpdate'):detail}
        {error&&<div className={styles.error}>{error}</div>}
        {rate&&<div className={styles.error}>{rate}</div>}
      </div>
    </Modal>}
  </Panel>;
}
