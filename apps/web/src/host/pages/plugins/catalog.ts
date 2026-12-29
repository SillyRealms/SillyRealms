import type {PluginManifest} from '../../client/plugins.js';
import type { AppLocale } from '../../../ui/locale.js';
export type PluginItem = import('../../client/plugins.js').InstalledPlugin & {
  version?:string;
  description?:string|undefined;
  github?:{repository:string;commit:string};
  upgrade?:{version:string;notes?:string};
  manifest?:PluginManifest|null;
};

export function pluginDisplayText(plugin: PluginItem, locale: AppLocale) {
  const translation = plugin.translations?.[locale];
  return {
    name: translation?.name || plugin.manifest?.name || plugin.name || plugin.id,
    description: translation?.description || plugin.manifest?.description,
  };
}
