import {pluginName,type InstalledPlugin} from '../../client/plugins.js';
import type { AppLocale } from '../../../ui/locale.js';
export type PluginItem = InstalledPlugin & {
  version?:string;
  description?:string|undefined;
  github?:{repository:string;commit:string}|{repository:string;sha256:string;releaseId:string;assetId:string};
  newRelease?:{version:string;checkedAt:number};
};

export function pluginDisplayText(plugin: PluginItem, locale: AppLocale) {
  const translation = plugin.translations?.[locale];
  return {
    name: pluginName(plugin,locale),
    description: translation?.description || plugin.manifest?.description,
  };
}
