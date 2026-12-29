import {useEffect,useId,useState} from 'react';
import {ArrowDown,ArrowUp,ChevronDown,CirclePlus,X} from 'lucide-react';
import {useTranslation} from 'react-i18next';
import {moveDependency,type Definition} from '../../client/agent-definitions.js';
import type {Extensions} from '../../client/agent-editor.js';
import {pluginName,type InstalledPlugin} from '../../client/plugins.js';
import {PluginCapabilityBadges} from '../../controls/management/ManagementData.js';
import {useResource} from '../../controls/management/data.js';
import {currentLocale} from '../../../ui/i18n/instance.js';
import {ErrorNotice,Loading} from '../../../ui/app/ui.js';
import {Button,IconButton} from '../../../ui/components/ui/Button.js';
import {Modal} from '../../../ui/components/ui/Modal.js';
import {Switch} from '../../../ui/components/ui/Switch.js';
import styles from './Agents.module.css';

type Props={d:Definition;change:(d:Definition)=>void};

export function AgentPlugins({d,change}:Props){
  const {t}=useTranslation('agents');
  const [expanded,setExpanded]=useState(false);
  const panel=useId();
  return <section className={styles.advanced}>
    <h3>
      <button type="button" className={styles.disclosure} aria-expanded={expanded} aria-controls={panel}
        onClick={()=>setExpanded(!expanded)}>
        {t('advanced')}<ChevronDown size={18} aria-hidden="true"/>
      </button>
    </h3>
    <div id={panel} hidden={!expanded}>
      {expanded&&<>
        <div className={styles.dependency}>
          <div><strong>{t('useWorld')}</strong><small>{t('worldHint')}</small></div>
          <Switch label={t('useWorld')} checked={d.useWorld} onChange={useWorld=>change({...d,useWorld})}/>
        </div>
        <Dependencies d={d} change={change}/>
      </>}
    </div>
  </section>;
}

function PluginInfo({id,plugin,showId=false,inPicker=false}:{
  id:string;plugin:InstalledPlugin|undefined;showId?:boolean;inPicker?:boolean;
}){
  const {t}=useTranslation('agents');
  const name=plugin?pluginName(plugin,currentLocale()):id;
  const warning=!plugin?t('missing'):plugin.error?t('failed'):!plugin.enabled?t('globallyOff'):'';
  return <span className={styles.pluginInfo}>
    <strong title={id}>{name}</strong>
    {(inPicker||showId)&&id!==name&&<small>{id}</small>}
    {plugin&&!plugin.error&&<span className={styles.badges}><PluginCapabilityBadges plugin={plugin} presetOnly={inPicker}/></span>}
    {warning&&<small className={styles.warning}>{warning}</small>}
  </span>;
}

function Dependencies({d,change}:Props){
  const {t}=useTranslation('agents');
  const {value,error,loading,reload}=useResource<Extensions>('/plugins');
  const [previous,remember]=useState<Extensions>();
  const [picks,setPicks]=useState<string[]|null>(null);
  useEffect(()=>{if(value)remember(value);},[value]);
  useEffect(()=>{
    window.addEventListener('focus',reload);
    return ()=>window.removeEventListener('focus',reload);
  },[reload]);
  const catalog=(value??previous)?.items??[];
  const installed=new Map(catalog.map(item=>[item.id,item]));
  const nameCounts=new Map<string,number>();
  for(const plugin of catalog){
    const name=pluginName(plugin,currentLocale());
    nameCounts.set(name,(nameCounts.get(name)??0)+1);
  }
  const added=new Set(d.plugins);
  const remaining=catalog.filter(item=>!added.has(item.id));
  const available=(plugin?:InstalledPlugin)=>!!plugin?.enabled&&!plugin.error;
  const selected=picks?.filter(id=>!added.has(id)&&available(installed.get(id)))??[];
  const confirm=()=>{
    change({...d,plugins:[...d.plugins,...selected]});
    setPicks(null);
  };
  return <>
    <div className={styles.dependency}>
      <div><strong>{t('plugins')}</strong>{d.plugins.length>0&&<small>{t('pluginHint')}</small>}</div>
      <Button icon={<CirclePlus size={16}/>} aria-haspopup="dialog" disabled={!value}
        onClick={()=>setPicks([])}>{t('addPlugins')}</Button>
    </div>
    {error&&<ErrorNotice message={error} onRetry={reload}/>}
    {loading&&!previous&&<Loading/>}
    {d.plugins.map((id,index)=>{
      const item=installed.get(id);
      const name=item?pluginName(item,currentLocale()):id;
      const ambiguous=(nameCounts.get(name)??0)>1;
      const label=ambiguous?name+' · '+id:name;
      const move=(step:1|-1)=>change({...d,plugins:moveDependency(d.plugins,index,step)});
      return <div key={id} className={styles.dependency} data-plugin={id}>
        {value||previous?<PluginInfo plugin={item} id={id} showId={ambiguous}/>:<strong>{id}</strong>}
        <div className={styles.pluginActions}>
          {d.plugins.length>1&&<>
            <IconButton aria-label={t('moveUp')+' '+label} disabled={!index} onClick={()=>move(-1)}><ArrowUp size={16}/></IconButton>
            <IconButton aria-label={t('moveDown')+' '+label} disabled={index===d.plugins.length-1} onClick={()=>move(1)}><ArrowDown size={16}/></IconButton>
          </>}
          <IconButton aria-label={t('removePlugin',{name:label})} onClick={()=>change({...d,plugins:d.plugins.filter(key=>key!==id)})}>
            <X size={16}/>
          </IconButton>
        </div>
      </div>;
    })}
    {picks&&<Modal title={t('addPlugins')} titleHelp={{label:t('pluginHelpLabel'),text:t('pluginHelp')}}
      onClose={()=>setPicks(null)} footer={<>
      <Button onClick={()=>setPicks(null)}>{t('cancel')}</Button>
      <Button variant="primary" disabled={!value||!selected.length} onClick={confirm}>{t('confirmAdd')}</Button>
    </>}>
      {error&&<ErrorNotice message={error} onRetry={reload}/>}
      {!remaining.length&&<p>{t(catalog.length?'allAdded':'noPlugins')}</p>}
      {remaining.map(plugin=><label key={plugin.id} className={styles.choice} data-plugin={plugin.id}>
        <input type="checkbox" disabled={!available(plugin)} checked={selected.includes(plugin.id)}
          onChange={event=>setPicks(event.target.checked?[...selected,plugin.id]:selected.filter(id=>id!==plugin.id))}/>
        <PluginInfo plugin={plugin} id={plugin.id} inPicker/>
      </label>)}
    </Modal>}
  </>;
}
