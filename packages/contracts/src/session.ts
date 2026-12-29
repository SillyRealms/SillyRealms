import {keyOf,providerRef,type Directory,type EffectiveUI} from './stage.js';
import {z} from 'zod';
import {id,thinkingLevel} from './agent-ui.js';
const key=providerRef.safeExtend({id});
const unique=(rows:z.infer<typeof key>[])=>new Set(rows.map(keyOf)).size===rows.length;
const choices=z.array(key.safeExtend({enabled:z.literal(false)})).refine(unique);
const order=z.array(key).refine(unique);
export const selection=z.strictObject({slots:choices,messageRules:choices,messageRuleOrder:order});
export type Selection=z.infer<typeof selection>;
export const uiChange=z.discriminatedUnion('op',[
  z.strictObject({op:z.literal('slot.enabled'),target:key,enabled:z.boolean()}),
  z.strictObject({op:z.literal('messageRule.enabled'),target:key,enabled:z.boolean()}),
  z.strictObject({op:z.literal('messageRules.order'),order}),
]);
export type UIChange=z.infer<typeof uiChange>;
export type ThinkingLevel=z.infer<typeof thinkingLevel>;
export const storyExpansion=z.strictObject({storyAfterExpanded:z.boolean(),storyRunAsideExpanded:z.boolean()});
export type StoryExpansion=z.infer<typeof storyExpansion>;
export const agentConfig=z.strictObject({agentId:id,apiModelConfigId:id.nullable(),thinkingLevel:thinkingLevel.nullable()});
export const runtimeConfig=agentConfig.extend({ui:selection,fontSize:z.int().min(13).max(21),
  observationEnabled:z.boolean(),...storyExpansion.shape});
export type AgentConfig=Readonly<z.infer<typeof agentConfig>>;
export type RuntimeConfig=Readonly<z.infer<typeof runtimeConfig>>;
export type ComponentConfig=Omit<RuntimeConfig,'observationEnabled'|keyof StoryExpansion>;
export type FrameConfig=Omit<RuntimeConfig,'observationEnabled'>;
export type Session=Readonly<{id:string;title:string|null;runtimeConfig:RuntimeConfig;createdAt:number;updatedAt:number}>;
export type Target=Readonly<{sessionId:string;runtimeConfig:AgentConfig}>;
export const worldDisplay=z.strictObject({
  id,revision:z.int().positive(),userCharacterId:id,openingId:id,name:id,cover:id.optional(),
  characters:z.array(z.strictObject({id,name:id,avatar:id.optional()})),
  resources:z.array(z.strictObject({type:id,items:z.array(z.strictObject({
    id,asset:id,characterIds:z.array(id).optional(),metadata:z.record(z.string(),z.json()).optional()
  }))})),
});
export type WorldDisplay=z.infer<typeof worldDisplay>;
export const worldPresentation=worldDisplay.omit({userCharacterId:true,openingId:true});
export type WorldPresentation=z.infer<typeof worldPresentation>;
export const sessionInfo=z.strictObject({title:z.string().nullable(),sessionId:id,runtimeConfig,effectiveAgentId:id.nullable()});
export const sessionDetail=sessionInfo.extend({world:worldDisplay.nullable()});
export type SessionInfo=Readonly<z.infer<typeof sessionInfo>>;
export type SessionDetail=Readonly<z.infer<typeof sessionDetail>>;
export type StageView=Omit<SessionDetail,'runtimeConfig'> & {
  threadId:string;runtimeConfig:FrameConfig;ui:Directory;effectiveUI:EffectiveUI
};
