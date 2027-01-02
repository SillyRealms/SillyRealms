import {useTranslation} from 'react-i18next';
import type {InstalledPlugin,PluginManifest} from '../../client/plugins.js';
import {Badge} from '../../../ui/components/ui/Field.js';
import styles from './PluginCapabilityBadge.module.css';

type Props = {plugin:InstalledPlugin;presetOnly?:boolean} | {manifest:PluginManifest;skills:number};

function capabilityKinds(props:Props) {
  const manifest='plugin' in props ? props.plugin.manifest : props.manifest;
  const presetOnly='plugin' in props && props.presetOnly;
  const skills='plugin' in props ? props.plugin.skills.some(skill=>!presetOnly||!skill.disableModelInvocation) : props.skills;
  const {runtime,ui}=manifest??{};
  // A component used only to render the settings page has no stage presence.
  const components=ui?.slots?.length || ui?.messageRules?.some(rule=>rule.replacement.type==='component');
  const presetKinds=[
    [runtime?.variables?.length,'variables','agents:variables'],
    [runtime?.dynamicContext,'context','pluginDynamicContext'],
    [runtime?.tools?.length,'tool','agents:tools'],
    [skills,'skill','agents:skills'],
  ] as const;
  const kinds=presetOnly?presetKinds:[
    ...presetKinds,
    [runtime?.hooks?.length,'hook','pluginHooks'],
    [components,'component','stage:ui.components'],
    [ui?.messageRules?.length,'messageRule','pluginMessageRules'],
    [manifest?.agents?.length,'agent','pluginAgents'],
  ] as const;
  return kinds.filter(([declared])=>declared);
}

export function hasPresetCapabilities(plugin:InstalledPlugin) {
  return capabilityKinds({plugin,presetOnly:true}).length>0;
}

export function PluginCapabilityBadges(props:Props) {
  const {t}=useTranslation('common');
  const visible=capabilityKinds(props);
  const presetOnly='plugin' in props && props.presetOnly;
  if(!visible.length)return <small>{t(presetOnly?'agents:noPresetCapabilities':'pluginNoCapabilities')}</small>;
  return <>{visible.map(([,kind,label])=>
    <Badge className={styles.badge} data-kind={kind} key={kind}>{t(label)}</Badge>
  )}</>;
}
