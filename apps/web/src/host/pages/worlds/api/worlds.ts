type WorldUI={components?:{id:string;path:string}[]};
import { api, ApiError } from '../../../client/request.js';
import type { HttpRequest } from '../../../client/request.js';
import type { ResourceGroup } from '../world-resources.js';
import type {Presentation} from '../presentation.js';
import type {StateSchema} from '../state-validation.js';
export type {StateDefinition} from '../state-validation.js';
export type Tag={name:string;worldCount:number};
export type WorldPublication={
 authors:Array<{name:string;url?:string}>;creatorNotes?:string;
 release:{version:string;publishedAt:string;notes:string};homepage?:string;updateUrl?:string;
};
export type WorldVersionSummary={
 currentVersion:string;latestVersion:string|null;
 updateStatus:'noSource'|'notChecked'|'checking'|'ready'|'failed';
};
export type WorldRelease={
 version:string;title?:string;publishedAt:string;notes:string;specVersion:string;supported:boolean;
 artifact:{format:'zip'|'json';url:string;sha256:string;sizeBytes:number};
};
export type WorldVersionsView=WorldVersionSummary & {
 worldId:string;lastSuccessAt:number|null;lastAttemptAt:number|null;errorCode:string|null;versions:WorldRelease[];
};
export type WorldVersionApplication={version:string;expectedSha256:string;expectedRevision:number};
export type WorldListItem={id:string;revision:number;name:string;publication:WorldPublication;cover:string|null;coverMosaicEnabled:boolean;tags:string[];sessionCount:number;createdAt:number;updatedAt:number};
type ContentLoad = {
 mode?: 'always' | 'onMention' | 'onDemand' | 'never';
 order?: number;
 description?: string;
 keywords?: string[];
 keywordLogic?: 'any' | 'all';
 excludeKeywords?: string[];
};
export type Character={id:string;name:string;presentation?:Presentation;prompt?:string;avatar?:string;userSelectable?:boolean;load?:ContentLoad};
export type Opening={state?:{run:Record<string,import('../state-validation.js').Json>};userCharacterIds?:string[];presentation?:Presentation;id:string;name:string;content:string};
export type LoreEntry={id:string;title?:string;prompt:string;enabled?:boolean;load?:ContentLoad};
export type WorldDetail=WorldVersionSummary & {id:string;contentKey:string;revision:number;publication:WorldPublication;name:string;cover:string|null;coverMosaicEnabled:boolean;tags:string[];
 presentation:Presentation|null;characters:Character[];openings:Opening[];
 resources:ResourceGroup[]|null;
 sourceId:string;specVersion:"1.0";lorebook:LoreEntry[]|null;stateDefinition:StateSchema|null;
 ui:WorldUI|null;extensions:unknown;
 createdAt:number;updatedAt:number};
export type WorldPatch=Partial<Pick<WorldDetail,'name'|'tags'|'coverMosaicEnabled'>>;
export type Session={id:string;worldId:string;title:string|null;updatedAt:number;cover:string|null};


export async function requestWorldDetail(path:string,options?:RequestInit,request:HttpRequest=api){
  const url=path.replace(/\/apply-version$/,'');
  if(options?.method)await request(path,options);
  const signal=options?.signal;
  const record=await request<WorldDetail & {state?:StateSchema}>(url,signal?{signal}:{});
  if(!record?.id)throw new ApiError('INVALID_RESPONSE','Invalid world detail');
  const item:WorldDetail={...record,contentKey:String(record.revision),presentation:record.presentation??null,
    resources:record.resources??null,stateDefinition:record.state??null,lorebook:record.lorebook??null,ui:record.ui??null,
    currentVersion:record.publication.release.version,latestVersion:null,updateStatus:record.publication.updateUrl?'notChecked':'noSource'};
  return {item};
}
