import type {JsonObject} from '@sillyrealms/contracts/stage';

export type ResourceItem = {
  id: string; asset: string; prompt: string;
  characterIds?: string[]; metadata?: JsonObject;
};
export type ResourceGroup = { type: string; prompt?: string; items: ResourceItem[] };
