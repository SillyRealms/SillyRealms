import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import {PluginUninstall} from './PluginUninstall.js';
import {PluginInstall} from './PluginInstall.js';
import {watchPlugins} from '../../client/plugins.js';
import {errorMessage} from '../../../ui/i18n/errors.js';
import { CircleArrowUp, Copy, Trash2 } from 'lucide-react';
import { Navigate, useParams, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useNotify } from '../../../ui/components/ui/Notifications.js';
import { useTabIndicator } from '../../../ui/components/ui/useTabIndicator.js';
import { PageHeader } from '../../../ui/components/ui/PageHeader.js';
import {PackageView} from '../../stage/index.js';
import {useSurface} from '../../controls/appearance/index.js';
import { Button, IconButton } from '../../../ui/components/ui/Button.js';
import { Badge } from '../../../ui/components/ui/Field.js';
import { Switch } from '../../../ui/components/ui/Switch.js';
import { useLibraryWorkspace, WorkspaceItem } from '../../../ui/components/ui/WorkspaceItem.js';
import { ErrorNotice, Loading } from '../../../ui/app/ui.js';
import { PluginCapabilityBadges, PluginSourceBadge } from '../../controls/management/ManagementData.js';
import { useResource } from '../../controls/management/data.js';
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
  const [active, setActive] = useState<'settings'|'management'>('management');
  const surface=useSurface();
  const hasSettings = !!plugin.instanceId && plugin.enabled && !!plugin.manifest?.settings && !plugin.error;
  const showSettings = hasSettings && active === 'settings';
  const tabs=useTabIndicator(showSettings?'settings':'management');

  return <>
    <nav ref={tabs} className={styles.tabs} aria-label={plugin.name || plugin.id}>
      <Button variant="tab" aria-current={!showSettings ? 'page' : undefined} onClick={() => setActive('management')}>
        {t('pluginManagement')}
      </Button>
      {hasSettings && <Button variant="tab" aria-current={showSettings ? 'page' : undefined} onClick={() => setActive('settings')}>
        {t('pluginSettings')}
      </Button>}
    </nav>
    {showSettings && <section className={styles.detailBody+' sr-tab-panel'} aria-label={t('pluginSettings')}>
      <PackageView key={plugin.instanceId} {...surface} id={plugin.id} instanceId={plugin.instanceId!} onStale={refresh}/>
    </section>}
    <section className={styles.detailBody+' sr-tab-panel'} aria-label={t('pluginManagement')} hidden={showSettings}>
      {children}
    </section>
  </>;
}

function usePluginCatalog(){
  const catalog=useResource<{items:PluginItem[]}>('/plugins');
  const {replace}=catalog;
  const notify=useNotify();
  const pending=useRef<AbortController|null>(null);
  const refresh=useCallback(async()=>{
    pending.current?.abort();
    const controller=pending.current=new AbortController();
    const {signal}=controller;
    try{
      const rows=await api<{items:PluginItem[]}>('/plugins',{signal});
      if(!signal.aborted)replace(rows);
    }catch(error){if(!signal.aborted)notify({error});}
    finally{if(pending.current===controller)pending.current=null;}
  },[replace,notify]);
  useEffect(()=>{
    const controller=new AbortController();
    let retry:number|undefined,connected=false;
    const subscribe=()=>{
      void watchPlugins(controller.signal,({id,count})=>{
        if(controller.signal.aborted)return;
        const changed=connected||!!id||count>0;
        connected=true;
        if(!changed)return;
        // Refresh in place so a notification keeps the current tab and any open dialog.
        void refresh();
      }).catch(()=>{}).finally(()=>{
        if(!controller.signal.aborted)retry=window.setTimeout(subscribe,5000);
      });
    };
    subscribe();
    return ()=>{controller.abort();pending.current?.abort();clearTimeout(retry);};
  },[refresh]);
  return {...catalog,refresh};
}

export function PluginsPage() {
  const { t } = useTranslation('common');
  const navigate = useNavigate();

  const [removing,setRemoving]=useState<PluginItem>();
  const [target,setTarget]=useState<PluginItem|null>();
  const { publisher, name } = useParams();
  const catalog = usePluginCatalog();
  const notify = useNotify();
  const {workspace, wide} = useLibraryWorkspace();
  const [busy, setBusy] = useState(false);
  const locale = currentLocale();
  const items = (catalog.value?.items ?? []).map(plugin => ({ ...plugin, ...pluginDisplayText(plugin, locale) }));
  const selected = publisher ? items.find(p => p.id === publisher+'/'+name) : wide ? items[0] : undefined;
  if (publisher && catalog.value && !selected) return <Navigate to="/plugins" replace/>;
  const title = selected?.name;
  const github = selected?.github;
  const updateVersion=selected?.upgrade?.version;
  const updateLabel = updateVersion && t('pluginUpdateTo',{version:updateVersion});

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
    {target!==undefined&&<PluginInstall target={target} close={()=>setTarget(undefined)} installed={item=>{
      setTarget(undefined);
      catalog.reload();
      navigate('/plugins/'+item.id);
    }}/>}
    <PageHeader title={t('plugins')} actions={<Button variant="primary" disabled={busy||catalog.loading}
      aria-label={t('pluginInstall')} onClick={()=>setTarget(null)}><span className={styles.installLong}>{t('pluginInstall')}</span><span className={styles.installShort}>{t('pluginInstallShort')}</span></Button>}/>
    <div ref={workspace} className={styles.workspace} data-wide={wide}>
      {catalog.loading ? <div className={styles.feedback}><Loading/></div> : catalog.error ? (
        <div className={styles.feedback}><ErrorNotice message={catalog.error} onRetry={catalog.reload}/></div>
      ) : <>
        {(wide || !publisher) && <nav className={styles.list} data-plugin-list aria-label={t('plugins')}>
          {items.length === 0 && <p>{t('pluginEmpty')}</p>}
          {items.map(plugin => <WorkspaceItem key={plugin.id} to={'/plugins/' + plugin.id} selected={selected?.id === plugin.id}>
            <span className={styles.itemHeading}><strong title={plugin.name}>{plugin.name}</strong><PluginSourceBadge source={plugin.source}/><PluginStatus plugin={plugin}/></span>
            <span className={styles.itemId} title={plugin.id}>{plugin.id}</span>
          </WorkspaceItem>)}
        </nav>}
        {selected ? <section key={selected.id + ':' + selected.installationRevision} className={styles.detail} aria-label={title}>
          <header className={styles.detailHeader}>
            <h2 title={title}>{title}</h2>
            <PluginSourceBadge source={selected.source}/>
            {updateVersion&&<Button className={styles.updateBadge} size="compact" icon={<CircleArrowUp size={16}/>}
              aria-label={updateLabel} title={updateLabel} aria-haspopup="dialog" disabled={busy} onClick={()=>setTarget(selected)}>
              <span className={styles.updateVersion}>v{updateVersion}</span>
            </Button>}
            <PluginStatus plugin={selected}/>
          </header>
          <PluginDetailSections plugin={selected} refresh={catalog.refresh}>
            <dl className={styles.facts}>
              <dt>{t('pluginPublisher')}</dt>
              <dd className={styles.identifier}><code>{selected.id}</code>{typeof navigator.clipboard?.writeText === 'function' && <IconButton size="compact" aria-label={t('pluginCopyId')} onClick={() => void copyId(selected.id)}><Copy size={14}/></IconButton>}</dd>
              {selected.version && <><dt>{t('pluginVersion')}</dt><dd>{selected.version}</dd></>}
              {github&&<><dt>{t('pluginGithub')}</dt><dd>{github.repository} · {github.commit.slice(0,8)}</dd></>}
              {selected.description && <><dt>{t('pluginIntro')}</dt><dd>{selected.description}</dd></>}
              <dt className={styles.capabilityLabel}>{t('pluginCapabilities')}</dt>
              <dd className={styles.capabilities}><PluginCapabilityBadges plugin={selected}/></dd>
              {!!selected.agents?.length && <>
                <dt className={styles.capabilityLabel}>{t('pluginAgents')}</dt>
                <dd>{selected.agents.map(agent=><div key={agent.id}>{agent.name} · <code>{agent.agentId}</code></div>)}</dd>
              </>}
              {selected.manifest?.runtime?.hooks?.includes('runDeleted')&&<><dt>runDeleted</dt><dd>{t('pluginDeletionScope')}</dd></>}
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
