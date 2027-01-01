import {z} from 'zod';
import {pluginIdPattern} from './plugin.js';

export const id=z.string().min(1).refine(s=>s.trim()===s);
export const thinkingLevel=z.enum(['off','minimal','low','medium','high','xhigh','max']);
const options=z.strictObject({temperature:z.number().optional(),thinkingLevel:thinkingLevel.optional()});
const common={modelConfigId:id.optional(),tag:z.string().optional(),timeoutMs:z.int().positive().max(2_147_483_647).optional()};
export const formal=z.strictObject({
  ...common,agentId:id,input:z.string().refine(s=>!!s.trim()),threadId:id.optional(),options:options.optional(),
});
export const temporary=formal;
const message=z.strictObject({role:z.enum(['system','user','assistant']),content:z.string()});
export const direct=z.strictObject({
  ...common,
  options:options.extend({maxOutputTokens:z.int().positive().optional()}).optional(),
  messages:z.array(message).min(1),
  plugins:z.array(z.string().regex(pluginIdPattern)).refine(ids=>new Set(ids).size===ids.length).readonly().optional(),
});
export type RunRequest=z.input<typeof formal>;
export type TemporaryRequest=z.input<typeof temporary>;
export type DirectRequest=z.input<typeof direct>;
