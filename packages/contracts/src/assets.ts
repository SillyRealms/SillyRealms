import {z} from 'zod';
import {providerRef} from './stage.js';
import type {ProviderRef} from './plugin.js';

export type Asset = ProviderRef & Readonly<{uri:string;url:string;mimeType:string;size:number}>;
export type AssetSources = readonly (ProviderRef & {version:string})[];
export type AssetPage = {items:readonly Asset[];nextCursor:string|null};

const text=z.string().min(1);
const lookup={uri:text};
const read={...lookup,url:text.optional()};
const list={cursor:text.optional()};
const empty=z.strictObject({}).transform(():object=>({}));
export const assetQuery=z.union([providerRef.safeExtend(lookup),z.strictObject(lookup),providerRef.safeExtend(list),empty]);
export const assetRead=z.union([providerRef.safeExtend(read),z.strictObject(read)]);
const target=providerRef.safeExtend({expectedVersion:text});
export const assetGetRequest=z.union([target.safeExtend(lookup),target.safeExtend(list),empty]);
export const assetReadRequest=target.safeExtend(read);
