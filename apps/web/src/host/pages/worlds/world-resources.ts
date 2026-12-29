import type {WorldPresentation} from '@sillyrealms/contracts/session';

export type ResourceItem = WorldPresentation['resources'][number]['items'][number] & {prompt:string};
export type ResourceGroup = { type: string; prompt?: string; items: ResourceItem[] };
