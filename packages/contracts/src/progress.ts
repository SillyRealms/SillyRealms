import {z} from 'zod';

// Request progress and session notifications share the payload validators, not the routing metadata.
const key=z.string().min(1),count=z.int().nonnegative();
const fields=z.strictObject({content:z.string(),reasoning_content:z.string().optional()});
export const delta=z.strictObject({
  messageId:key,offset:count,reasoningOffset:count.optional(),status:z.enum(['streaming','complete','partial']),
  messages:z.tuple([z.strictObject({role:z.literal('assistant'),delta:fields,snapshot:fields.optional()})]),
}).refine(e=>e.messages[0].delta.reasoning_content===undefined||e.reasoningOffset!==undefined);

const tool=z.strictObject({assistantEntryId:key,toolCallId:key,assistantSeq:count,order:count,afterMessageId:key,label:z.string(),summary:z.string()});
const running=tool.extend({status:z.literal('running')});
const finished=tool.extend({status:z.enum(['success','failed','interrupted'])});
export const recordedTool=z.union([running,finished.extend({resultEntryId:key})]);
export const temporaryTool=z.union([running,finished]);
export const usage=z.strictObject({
  inputTokens:count,outputTokens:count,totalTokens:count,cacheReadTokens:count,cacheWriteTokens:count,complete:z.boolean(),
});
