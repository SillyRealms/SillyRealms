import { Suspense, useEffect, useRef, useState, type ReactNode } from 'react';
import {PluginUninstall} from './PluginUninstall.js';
import {PluginInstall} from './PluginInstall.js';
import {checkPluginUpdates,pluginPath,setPluginPin} from '../../client/plugins.js';
import {useRetryTime} from '../../controls/management/data.js';
import {formatDate} from '../../../ui/i18n/format.js';
import {errorMessage} from '../../../ui/i18n/errors.js';
import { CircleArrowUp, Copy, RefreshCw, Trash2 } from 'lucide-react';
import { Navigate, useMatch, useParams, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useNotify } from '../../../ui/components/ui/Notifications.js';
import { useTabIndicator } from '../../../ui/components/ui/useTabIndicator.js';
import { PageHeader } from '../../../ui/components/ui/PageHeader.js';
import {PluginPageError,PluginPageView,usePluginPages,usePluginResource} from '../../plugin-pages/index.js';
import { Button, IconButton } from '../../../ui/components/ui/Button.js';
import { Badge } from '../../../ui/components/ui/Field.js';
import { Switch } from '../../../ui/components/ui/Switch.js';
import { useLibraryWorkspace, WorkspaceItem } from '../../../ui/components/ui/WorkspaceItem.js';
import { ErrorNotice, Loading } from '../../../ui/app/ui.js';
import { PluginCapabilityBadges, PluginSourceBadge } from '../../controls/management/ManagementData.js';
import { api } from '../../client/request.js';
import { pluginDisplayText, type PluginItem } from './catalog.js';
import { currentLocale } from '../../../ui/i18n/instance.js';

import styles from './Plugins.module.css';

function PluginStatus({ plugin }: { plugin: PluginItem }) {
  const { t } = useTranslation('common');
  if (plugin.error) return <Badge intent="danger">{t('pluginLoadFailed')}</Badge>;
  return <Badge intent={plugin.enabled ? 'success' : 'neutral'}>
    {t(plugin.enabled ? 'pluginEnabled' : 'pluginDisabled')}
  </Badge>;
}

function PluginDetailSections({plugin,refresh,children}:{plugin:PluginItem;refresh:()=>void;children:ReactNode}) {
  const { t } = useTranslation('common');
  const navigate=useNavigate();
  const settingsRoute=useMatch('/plugins/:publisher/:name/settings');
  const path=pluginPath(plugin.id);
  const hasSettings=!!plugin.instanceId&&!!plugin.manifest?.pages?.settings;
  const showSettings=hasSettings&&!!settingsRoute;
  const tabs=useTabIndicator(showSettings?'settings':'management');
  if(settingsRoute&&!hasSettings)return <Navigate to={path} replace/>;
  return <>
    <nav ref={tabs} className={styles.tabs} aria-label={plugin.name || plugin.id}>
      <Button variant="tab" aria-current={!showSettings ? 'page' : undefined} onClick={() => navigate(path)}>
        {t('pluginManagement')}
      </Button>
      {hasSettings && <Button variant="tab" aria-current={showSettings ? 'page' : undefined} onClick={() => navigate(path+'/settings')}>
        {t('pluginSettings')}
      </Button>}
      {plugin.instanceId&&plugin.manifest?.pages?.home&&<Button onClick={()=>navigate(path+'/home')}>{t('pluginOpenHome')}</Button>}
    </nav>
    {showSettings && <section className={styles.detailBody+' sr-tab-panel'} aria-label={t('pluginSettings')}>
      <Suspense fallback={<Loading/>}>
        <PluginPageView page="settings" id={plugin.id} instanceId={plugin.instanceId!} onStale={refresh}/>
      </Suspense>
    </section>}
    <section className={styles.detailBody+' sr-tab-panel'} aria-label={t('pluginManagement')} hidden={showSettings}>
      {children}
    </section>
  </>;
}

export function PluginsPage() {
  const { t } = useTranslation('common');
  const navigate = useNavigate();

  const [removing,setRemoving]=useState<PluginItem>();
  const [target,setTarget]=useState<PluginItem|null>();
  const { publisher, name } = useParams();
  const settingsRoute=useMatch('/plugins/:publisher/:name/settings');
  const catalog=usePluginResource<{items:PluginItem[];retryAt?:number}>('/plugins');
  const retryTime=useRetryTime(catalog.value?.retryAt);
  const [checking,setChecking]=useState(false);
  const pending=useRef<AbortController|null>(null);
  useEffect(()=>()=>pending.current?.abort(),[]);
  const {navigation,refreshNavigation}=usePluginPages();
  const notify = useNotify();
  const {workspace, wide} = useLibraryWorkspace();
  const [busy, setBusy] = useState(false);
  const locale = currentLocale();
  const items = (catalog.value?.items ?? []).map(plugin => ({ ...plugin, ...pluginDisplayText(plugin, locale) }));
  const selected = publisher ? items.find(p => p.id === publisher+'/'+name) : wide ? items[0] : undefined;
  if (publisher && catalog.value && !selected) return <Navigate to="/plugins" replace/>;
  if(settingsRoute&&catalog.error)return <PluginPageError id={publisher+'/'+name} page="settings"
    error={catalog.errorCode||catalog.error} retry={catalog.reload}/>;
  const pages=selected?.manifest?.pages;
  const pinned=!!selected&&!!navigation&&navigation.pinnedPlugins.includes(selected.id);
  const title = selected?.name;
  const github = selected?.github;
  const release=selected?.newRelease;
  const updateLabel=release&&t('pluginNewRelease',{version:release.version});
  const canCheck=!retryTime&&items.some(item=>item.github);

  async function check(){
    if(!canCheck||pending.current)return;
    const controller=pending.current=new AbortController();
    setChecking(true);
    try{
      const result=await checkPluginUpdates(controller.signal);
      if(controller.signal.aborted)return;
      if(result.failed||result.skipped)notify({error:t('pluginCheckPartial',result)});
      else notify({key:'common:pluginCheckComplete',values:result});
      await catalog.refresh();
    }catch(error){
      if(!controller.signal.aborted)notify({error});
    }finally{
      pending.current=null;
      setChecking(false);
    }
  }

  async function change(path: 'enabled'|'retry', method: 'PATCH'|'POST', body?: {enabled:boolean}) {
    if (!selected || busy || target!==undefined) return;
    setBusy(true);
    try {
      await api('/plugins/' + selected.id + '/' + path, {
        method, ...body&&{body:JSON.stringify(body)},
      });
      await catalog.refresh();
    } catch (error) {
      notify({ error });
    } finally {
      setBusy(false);
    }
  }
  async function pin(value:boolean){
    if(!selected||busy)return;
    setBusy(true);
    try{
      await setPluginPin(selected.id,selected.installationRevision,value);
      refreshNavigation();
    }catch(error){notify({error});void catalog.refresh();}
    finally{setBusy(false);}
  }
  async function copyId(id: string) {
    try {
      await navigator.clipboard.writeText(id);
      notify({ key: 'common:pluginIdCopied' });
    } catch (error) {
      notify({ error });
    }
  }

  return <section className={styles.page}>
    {removing&&<PluginUninstall plugin={removing} close={()=>{setRemoving(undefined);catalog.reload();}} removed={()=>{
      setRemoving(undefined);
      catalog.reload();
      navigate('/plugins',{replace:true});
    }}/>}
    {target!==undefined&&<PluginInstall target={target} retryTime={retryTime} refresh={catalog.refresh} close={()=>setTarget(undefined)} installed={item=>{
      setTarget(undefined);
      catalog.reload();
      navigate('/plugins/'+item.id);
    }}/>}
    <PageHeader title={t('plugins')} description={retryTime?t('githubRetryAt',{time:retryTime}):''} actions={<>
      <Button className={styles.checkUpdates} icon={<RefreshCw size={16}/>} loading={checking} disabled={!canCheck}
        aria-label={t('settings:checkUpdates')} title={t('settings:checkUpdates')} onClick={()=>void check()}>
        <span className={styles.checkLabel}>{t('settings:checkUpdates')}</span>
      </Button>
      <Button variant="primary" disabled={busy||catalog.loading} aria-label={t('pluginInstall')} onClick={()=>setTarget(null)}>
        <span className={styles.installLong}>{t('pluginInstall')}</span><span className={styles.installShort}>{t('pluginInstallShort')}</span>
      </Button>
    </>}/>
    <div ref={workspace} className={styles.workspace} data-wide={wide}>
      {catalog.loading ? <div className={styles.feedback}><Loading/></div> : catalog.error ? (
        <div className={styles.feedback}><ErrorNotice message={catalog.error} onRetry={catalog.reload}/></div>
      ) : <>
        {(wide || !publisher) && <nav className={styles.list} data-plugin-list aria-label={t('plugins')}>
          {items.length === 0 && <p>{t('pluginEmpty')}</p>}
          {items.map(plugin => <WorkspaceItem key={plugin.id} to={'/plugins/' + plugin.id} selected={selected?.id === plugin.id}>
            <strong className={styles.itemName} title={plugin.name}>{plugin.name}</strong>
            <span className={styles.itemId} title={plugin.id}>{plugin.id}</span>
            <span className={styles.itemTags}>
              <PluginSourceBadge source={plugin.source}/>
              <PluginStatus plugin={plugin}/>
            </span>
          </WorkspaceItem>)}
        </nav>}
        {selected ? <section key={selected.id + ':' + selected.installationRevision} className={styles.detail} aria-label={title}>
          <header className={styles.detailHeader}>
            <h2 title={title}>{title}</h2>
            <PluginSourceBadge source={selected.source}/>
            {release&&<Button className={styles.updateBadge} size="compact" icon={<CircleArrowUp size={16}/>}
              aria-label={updateLabel} title={t('pluginCompatibilityCheck')} aria-haspopup="dialog" disabled={busy||!!retryTime} onClick={()=>setTarget(selected)}>
              <span className={styles.updateVersion}>v{release.version}</span>
            </Button>}
            <PluginStatus plugin={selected}/>
          </header>
          <PluginDetailSections plugin={selected} refresh={catalog.refresh}>
            <dl className={styles.facts}>
              <dt>{t('pluginPublisher')}</dt>
              <dd className={styles.identifier}><code>{selected.id}</code>{typeof navigator.clipboard?.writeText === 'function' && <IconButton size="compact" aria-label={t('pluginCopyId')} onClick={() => void copyId(selected.id)}><Copy size={14}/></IconButton>}</dd>
              {selected.version && <><dt className={styles.multilineLabel}>{t('pluginVersion')}</dt><dd>{selected.version}
                {release&&<div className={styles.checked}>{t('pluginCompatibilityCheck')} {t('lastChecked',{time:formatDate(release.checkedAt,{dateStyle:'short',timeStyle:'short'})})}</div>}
              </dd></>}
              {github&&<><dt>{t('pluginGithub')}</dt><dd>{github.repository} · {'commit' in github
                ?<code title={github.commit}>{github.commit.slice(0,8)}</code>
                :<code title={github.sha256}>SHA256 {github.sha256.slice(0,12)}</code>}</dd></>}
              {selected.description && <><dt>{t('pluginIntro')}</dt><dd>{selected.description}</dd></>}
              <dt className={styles.multilineLabel}>{t('pluginCapabilities')}</dt>
              <dd className={styles.capabilities}><PluginCapabilityBadges plugin={selected}/></dd>
              {!!selected.agents?.length && <>
                <dt className={styles.multilineLabel}>{t('pluginAgents')}</dt>
                <dd>{selected.agents.map(agent=><div key={agent.id}>{agent.name} · <code>{agent.agentId}</code></div>)}</dd>
              </>}
              {selected.manifest?.runtime?.hooks?.includes('runDeleted')&&<><dt>runDeleted</dt><dd>{t('pluginDeletionScope')}</dd></>}
              {navigation&&pages?.home&&<>
                <dt><label htmlFor="plugin-pin">{t('pluginPin')}</label></dt>
                <dd><Switch id="plugin-pin" checked={pinned} disabled={busy} label={t('pluginPin')} onChange={value=>void pin(value)}/></dd>
              </>}
              {!selected.error && <>
                  <dt><label htmlFor="plugin-enabled">{t('pluginEnable')}</label></dt>
                  <dd><Switch id="plugin-enabled" checked={selected.enabled} disabled={busy} label={t('pluginEnable')}
                    onChange={v => void change('enabled','PATCH',{enabled:v})}/></dd>
              </>}
            </dl>

            {selected.error==='GITHUB_PLUGIN_ID_MISMATCH'||selected.error==='PLUGIN_SPEC_UNSUPPORTED'?<p role="alert">{errorMessage(selected.error)}</p>:
              selected.error&&<ErrorNotice message={selected.error} onRetry={busy?undefined:()=>void change('retry','POST')}/>}
            <div className={styles.uninstall}>
              <Button intent="danger" disabled={busy} icon={<Trash2 size={16}/>} onClick={()=>setRemoving(selected)}>
                {t('pluginUninstall')}
              </Button>
            </div>
          </PluginDetailSections>
        </section> : publisher && <div className={styles.empty}><p>{t('pluginMissing')}</p></div>}
      </>}
    </div>
  </section>;
}
