import {useTranslation} from 'react-i18next';
import type {CapabilityPatch,CapabilitySwitch} from '@sillyrealms/contracts/plugin';
import {PluginCapabilityBadge} from '../../controls/management/ManagementData.js';
import {Switch} from '../../../ui/components/ui/Switch.js';
import {currentLocale} from '../../../ui/i18n/instance.js';
import type {PluginItem} from './catalog.js';
import styles from './Plugins.module.css';

export function PluginCapabilities({manifest,skills=0}:{manifest:PluginItem['manifest'];skills?:number}){
  const {t}=useTranslation('common');
  const {runtime,ui}=manifest??{};
  const kinds=[
    [runtime?.variables?.length,'variables','agents:variables'],
    [runtime?.dynamicContext,'context','pluginDynamicContext'],
    [runtime?.tools?.length,'tool','agents:tools'],
    [skills,'skill','agents:skills'],
    [runtime?.hooks?.length,'hook','pluginHooks'],
    [ui?.components?.length,'component','stage:ui.components'],
    [ui?.messageRules?.length,'messageRule','pluginMessageRules'],
    [manifest?.agents?.length,'agent','pluginAgents'],
    [manifest?.settings,'settings','pluginSettingsPage'],
  ] as const;
  const visible=kinds.filter(([declared])=>declared);
  if(!visible.length)return null;
  return <>
    <dt className={styles.capabilityLabel}>{t('pluginCapabilities')}</dt>
    <dd className={styles.capabilities}>
      {visible.map(([,kind,label])=><PluginCapabilityBadge key={kind} kind={kind}>{t(label)}</PluginCapabilityBadge>)}
    </dd>
  </>;
}

export function CapabilitySettings({plugin,busy,patch}:{
  plugin:PluginItem;busy:boolean;patch:(change:CapabilityPatch)=>void;
}){
  const {t}=useTranslation('common');
  const {manifest,installationRevision,capabilities=[],agents=[],skills=[]}=plugin;
  const translations=plugin.translations?.[currentLocale()]?.tools;
  function labels(choice:CapabilitySwitch){
    if(choice.kind==='variables')return [t('agents:variables'),plugin.variables.join(', ')];
    if(choice.kind==='dynamicContext')return [t('pluginDynamicContext'),t('agents:contextHint')];
    if(!('name' in choice))return [];
    const {name}=choice;
    if(choice.kind==='tools'){
      const tool=translations?.[name]??plugin.tools.find(item=>item.name===name);
      return [tool?.title??name,[name,tool?.description].filter(Boolean).join(' · ')];
    }
    if(choice.kind==='skills'){
      const skill=skills.find(item=>item.name===name);
      return [name,[skill?.description,skill?.disableModelInvocation&&t('pluginManualSkill')].filter(Boolean).join(' · ')];
    }
    return [name,name==='run.deleted'?t('pluginDeletionScope'):t('pluginHooks')];
  }
  const order=['variables','dynamicContext','tools','skills','hooks'];
  return <>
    <dl className={styles.facts}><PluginCapabilities manifest={manifest} skills={skills.length}/></dl>
    {capabilities.slice().sort((a,b)=>order.indexOf(a.kind)-order.indexOf(b.kind)).map(choice=>{
      const [name,description]=labels(choice);
      const key=choice.kind+('/'+('name' in choice?choice.name:''));
      return <div key={key} className={styles.capability}>
        <div><strong>{name}</strong><small>{description}</small></div>
        <Switch label={name??key} checked={choice.enabled} disabled={busy||!plugin.enabled||!!plugin.error}
          onChange={enabled=>patch({...choice,installationRevision,enabled})}/>
      </div>;
    })}
    {agents.map(agent=><div key={agent.id} className={styles.capability}>
      <div><strong>{agent.name}</strong><small>{agent.agentId}</small></div>
    </div>)}
    {!manifest&&!capabilities.length&&!agents.length&&<p>{t('pluginLoadFailed')}</p>}
  </>;
}
