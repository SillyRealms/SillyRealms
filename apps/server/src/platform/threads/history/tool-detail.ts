import type {ToolDetail,ToolDetailQuery} from '@sillyrealms/contracts/session-events';
import type {Assistant,ToolMessage} from '../../agent/history.js';
import type {Store} from '../store/index.js';
import {ensure} from '../types.js';

export function toolDetail(store:Store,runId:string,query:ToolDetailQuery):ToolDetail {
  const {assistantEntryId,resultEntryId,toolCallId}=query;
  const pair=store.toolPair(runId,assistantEntryId,resultEntryId);
  const blocks:Assistant['content']=JSON.parse(pair.blocks);
  const call=blocks.filter(block=>block.type==='toolCall')[pair.orderIndex];
  ensure(call && call.id===toolCallId && pair.callId===toolCallId && pair.name===call.name,'RECORD_NOT_FOUND');
  const content:ToolMessage['content']=JSON.parse(pair.content);
  // Only the arguments and delivered text belong in the reader. Keep internal details private.
  return {toolCallId,arguments:call.arguments,content:content.map(({text})=>({type:'text',text}))};
}
