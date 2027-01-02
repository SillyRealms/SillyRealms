import {useEffect,useId,useState} from 'react';
import {Check,Globe,Layers,Plus,Puzzle} from 'lucide-react';
import {useTranslation} from 'react-i18next';
import type {Definition} from '../../client/agent-definitions.js';
import type {Extensions} from '../../client/agent-editor.js';
import {pluginName,type InstalledPlugin} from '../../client/plugins.js';
import {PluginCapabilityBadges,PluginStatusBadge,hasPresetCapabilities} from '../../controls/management/ManagementData.js';
import {usePluginResource} from '../../plugin-pages/index.js';
import {currentLocale} from '../../../ui/i18n/instance.js';
import {ErrorNotice,Loading} from '../../../ui/app/ui.js';
import {Button} from '../../../ui/components/ui/Button.js';
import {Badge} from '../../../ui/components/ui/Field.js';
import {InfoHelp} from '../../../ui/components/ui/InfoHelp.js';
import {Modal} from '../../../ui/components/ui/Modal.js';
import {Switch} from '../../../ui/components/ui/Switch.js';
import styles from './Agents.module.css';

type Props={d:Definition;change:(d:Definition)=>void};

export function AgentPlugins({d,change}:Props){
  const {t}=useTranslation('agents');
  const worldHint=useId();
  return <section className={styles.configuration}>
    <h3>{t('advanced')}</h3>
    <div className={styles.group}>
      <div className={styles.setting}>
        <span className={styles.settingIcon}><Globe aria-hidden size={20}/></span>
        <strong>{t('useWorld')}</strong>
        <span className={styles.worldHint} id={worldHint}>{t('worldHint')}</span>
        <Switch label={t('useWorld')} describedBy={worldHint} checked={d.useWorld} onChange={useWorld=>change({...d,useWorld})}/>
      </div>
      <Dependencies d={d} change={change}/>
    </div>
  </section>;
}

function PluginChoice({plugin}:{plugin:InstalledPlugin}){
  const name=pluginName(plugin,currentLocale());
  return <span className={styles.pluginInfo}>
    <span className={styles.pluginHeading}>
      <strong title={plugin.id}>{name}</strong>
      <PluginStatusBadge plugin={plugin} showEnabled={false}/>
    </span>
    {plugin.id!==name&&<small>{plugin.id}</small>}
    {!plugin.error&&<span className={styles.badges}><PluginCapabilityBadges plugin={plugin} presetOnly/></span>}
  </span>;
}

function Dependencies({d,change}:Props){
  const {t}=useTranslation('agents');
  const helpId=useId();
  const {value,error,loading,reload,refresh}=usePluginResource<Extensions>('/plugins');
  const [picks,setPicks]=useState<string[]|null>(null);
  const [removed,setRemoved]=useState<{id:string;label:string;index:number;remaining:string[]}>();
  useEffect(()=>{
    window.addEventListener('focus',refresh);
    return ()=>window.removeEventListener('focus',refresh);
  },[refresh]);
  const catalog=value?.items??[];
  const installed=new Map(catalog.map(item=>[item.id,item]));
  const nameCounts=new Map<string,number>();
  for(const plugin of catalog){
    const name=pluginName(plugin,currentLocale());
    nameCounts.set(name,(nameCounts.get(name)??0)+1);
  }
  const added=new Set(d.plugins);
  const remaining=catalog.filter(item=>!added.has(item.id));
  const allAdded=catalog.length>0&&!remaining.length;
  const available=(plugin?:InstalledPlugin)=>!!plugin?.enabled&&!plugin.error&&hasPresetCapabilities(plugin);
  const selected=picks?.filter(id=>!added.has(id)&&available(installed.get(id)))??[];
  const positions=new Map(selected.map((id,index)=>[id,index+1]));
  const confirm=()=>{
    change({...d,plugins:[...d.plugins,...selected]});
    setPicks(null);
  };
  function remove(id:string,label:string,index:number){
    const plugins=d.plugins.filter(key=>key!==id);
    // Undo belongs to this exact draft list. Saving or editing the list replaces it.
    setRemoved({id,label,index,remaining:plugins});
    change({...d,plugins});
  }
  function undo(){
    if(removed?.remaining!==d.plugins)return;
    const plugins=[...d.plugins];
    plugins.splice(removed.index,0,removed.id);
    change({...d,plugins});
    setRemoved(undefined);
  }
  function renderDependency(id:string,index:number){
    const item=installed.get(id);
    const name=item?pluginName(item,currentLocale()):id;
    const ambiguous=(nameCounts.get(name)??0)>1&&name!==id;
    const label=ambiguous?name+' · '+id:name;
    return <li key={id} className={styles.dependency} data-plugin={id}>
      <span className={styles.position} aria-hidden="true">
        {d.plugins.length>1?String(index+1).padStart(2,'0'):<Layers size={18}/>}
      </span>
      <div className={styles.pluginInfo}>
        <strong title={id}>{name}</strong>
        {ambiguous&&<small>{id}</small>}
        {item&&!item.error&&<span className={styles.capabilities}><PluginCapabilityBadges plugin={item}/></span>}
      </div>
      <span className={styles.status}>
        {item?<PluginStatusBadge plugin={item}/>:value&&<Badge intent="warning">{t('pluginUninstalled')}</Badge>}
      </span>
      <Button className={styles.remove} variant="ghost" size="compact" aria-label={t('removePlugin',{name:label})}
        onClick={()=>remove(id,label,index)}>{t('remove')}</Button>
    </li>;
  }
  return <div className={styles.setting}>
    <span className={styles.settingIcon}><Puzzle aria-hidden size={20}/></span>
    <strong>{t('plugins')} <span className={styles.count}>{d.plugins.length}</span></strong>
    <div className={styles.hint}>
      {t('pluginHint')}
      <InfoHelp id={helpId} label={t('pluginHelpLabel')} text={t('pluginHelp')}/>
    </div>
    <div className={styles.dependencies}>
      {error&&<ErrorNotice message={error} onRetry={reload}/>}
      {loading&&<Loading/>}
      {d.plugins.length>0&&<ol className={styles.pluginList} aria-label={t('pluginOrder')}>
        {d.plugins.map(renderDependency)}
      </ol>}
      {removed?.remaining===d.plugins&&<div className={styles.undo}>
        <span role="status">{t('removedPlugin',{name:removed.label})}</span>
        <Button variant="ghost" size="compact" onClick={undo}>{t('undo')}</Button>
      </div>}
      <Button className={styles.addPlugins} icon={allAdded?<Check size={16}/>:<Plus size={16}/>}
        aria-haspopup="dialog" disabled={!value||allAdded} onClick={()=>setPicks([])}>
        {t(allAdded?'allAdded':'addPlugins')}
      </Button>
    </div>
    {picks&&<Modal title={t('addPlugins')} titleHelp={{label:t('pluginHelpLabel'),text:t('pluginHelp')}}
      onClose={()=>setPicks(null)} footer={<>
      <Button onClick={()=>setPicks(null)}>{t('cancel')}</Button>
      <Button variant="primary" disabled={!value||!selected.length} onClick={confirm}>{t('confirmAdd')}</Button>
    </>}>
      {error&&<ErrorNotice message={error} onRetry={reload}/>}
      {remaining.length>0&&<p className={styles.pickerHint}>{t('pickerHint')}</p>}
      {!remaining.length&&<p>{t(catalog.length?'allAdded':'noPlugins')}</p>}
      {remaining.map(plugin=><label key={plugin.id} className={styles.choice} data-plugin={plugin.id}>
        <input type="checkbox" disabled={!available(plugin)} checked={positions.has(plugin.id)}
          onChange={event=>setPicks(event.target.checked?[...selected,plugin.id]:selected.filter(id=>id!==plugin.id))}/>
        <PluginChoice plugin={plugin}/>
        {positions.has(plugin.id)&&<span className={styles.position}>{positions.get(plugin.id)}</span>}
      </label>)}
    </Modal>}
  </div>;
}
