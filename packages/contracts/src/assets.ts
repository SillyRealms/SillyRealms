import {z} from 'zod';
import {pluginIdPattern} from './plugin.js';

export type PluginId = `${string}/${string}`
export type AssetSource = 'world' | PluginId
export type Asset = Readonly<{
  source: AssetSource
  uri: string
  url: string
  mimeType: string
  size: number
}>
export type AssetSources = {
  world: { id: string, version: string } | null
  plugins: readonly { id: PluginId, version: string }[]
}
export type AssetPage = { items: readonly Asset[], nextCursor: string | null }

const source=z.union([z.literal('world'),z.string().regex(pluginIdPattern).transform(v=>v as PluginId)]);
const text=z.string().min(1);
const expectedWorld=z.strictObject({id:text,version:text}).optional();
const lookup={source:source.optional(),uri:text,expectedWorld};
export const assetQuery=z.union([
  z.strictObject(lookup),
  z.strictObject({source,cursor:text.optional(),expectedWorld}),
  z.strictObject({}).transform(():object=>({})),
]);
export const assetRead=z.strictObject({...lookup,url:text.optional()});
