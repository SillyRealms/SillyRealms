import {useTranslation} from 'react-i18next';
import type {InstalledPlugin} from '../../client/plugins.js';
import {Badge} from '../../../ui/components/ui/Field.js';

export function PluginStatusBadge({plugin,showEnabled=true}:{plugin:InstalledPlugin;showEnabled?:boolean}){
  const {t}=useTranslation('common');
  if(plugin.error)return <Badge intent="danger">{t('pluginLoadFailed')}</Badge>;
  if(!plugin.enabled)return <Badge>{t('pluginDisabled')}</Badge>;
  return showEnabled?<Badge intent="success">{t('pluginEnabled')}</Badge>:null;
}
