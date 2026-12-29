import {useTranslation} from 'react-i18next';
import type {InstalledPlugin,PluginManifest} from '../../client/plugins.js';
import {Badge} from '../../../ui/components/ui/Field.js';
import styles from './PluginCapabilityBadge.module.css';

type Props = {plugin:InstalledPlugin} | {manifest:PluginManifest;skills:number};

export function PluginCapabilityBadges(props:Props) {
  const {t}=useTranslation('common');
  const manifest='plugin' in props ? props.plugin.manifest : props.manifest;
  const skills='plugin' in props ? props.plugin.skills.length : props.skills;
  const {runtime,ui}=manifest??{};
  // A component used only to render the settings page has no stage presence.
  const components=ui?.slots?.length || ui?.messageRules?.some(rule=>rule.replacement.type==='component');
  const kinds=[
    [runtime?.variables?.length,'variables','agents:variables'],
    [runtime?.dynamicContext,'context','pluginDynamicContext'],
    [runtime?.tools?.length,'tool','agents:tools'],
    [skills,'skill','agents:skills'],
    [runtime?.hooks?.length,'hook','pluginHooks'],
    [components,'component','stage:ui.components'],
    [ui?.messageRules?.length,'messageRule','pluginMessageRules'],
    [manifest?.agents?.length,'agent','pluginAgents'],
  ] as const;
  const visible=kinds.filter(([declared])=>declared);
  if(!visible.length)return <small>{t('pluginNoCapabilities')}</small>;
  return <>{visible.map(([,kind,label])=>
    <Badge className={styles.badge} data-kind={kind} key={kind}>{t(label)}</Badge>
  )}</>;
}
