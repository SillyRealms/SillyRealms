import {ArrowUp,ArrowDown} from 'lucide-react';
import {useTranslation} from 'react-i18next';
import {moveDependency,type Definition} from '../../client/agent-definitions.js';
import type {InstalledPlugin} from '../../client/plugins.js';
import {currentLocale} from '../../../ui/i18n/instance.js';
import {IconButton} from '../../../ui/components/ui/Button.js';
import {Switch} from '../../../ui/components/ui/Switch.js';
import styles from './Agents.module.css';

export function AgentPlugins({d,catalog,change}:{d:Definition;catalog:InstalledPlugin[];change:(d:Definition)=>void}){
  const {t}=useTranslation('agents');
  const installed=new Map(catalog.map(p=>[p.id,p]));
  const ids=[...d.plugins,...catalog.map(p=>p.id).filter(id=>!d.plugins.includes(id))];
  return <section>
    <div className={styles.dependency}>
      <div><strong>{t('useWorld')}</strong><small>{t('worldHint')}</small></div>
      <Switch label={t('useWorld')} checked={d.useWorld} onChange={useWorld=>change({...d,useWorld})}/>
    </div>
    <h3>{t('plugins')}</h3>
    <p className={styles.muted}>{t('pluginHint')}</p>
    {!ids.length&&<p className={styles.muted}>{t('noPlugins')}</p>}
    {ids.map((id,i)=>{
      const item=installed.get(id),selected=i<d.plugins.length;
      const name=item?.translations?.[currentLocale()]?.name??item?.name??id;
      const warning=!item?t('missing'):item.error?t('failed'):!item.enabled?t('globallyOff'):'';
      const move=(step:1|-1)=>change({...d,plugins:moveDependency(d.plugins,i,step)});
      return <div key={id} className={styles.dependency} data-plugin={id}>
        <div>
          <strong>{name}</strong>{name!==id&&<small>{id}</small>}
          {warning&&<small data-unavailable={selected}>{warning}</small>}
        </div>
        {selected&&<>
          <IconButton aria-label={t('moveUp')+' '+name} disabled={!i} onClick={()=>move(-1)}><ArrowUp size={15}/></IconButton>
          <IconButton aria-label={t('moveDown')+' '+name} disabled={i===d.plugins.length-1} onClick={()=>move(1)}><ArrowDown size={15}/></IconButton>
        </>}
        <Switch label={name} checked={selected} disabled={!selected&&!!warning}
          onChange={on=>change({...d,plugins:on?[...d.plugins,id]:d.plugins.filter(key=>key!==id)})}/>
      </div>;
    })}
  </section>;
}
