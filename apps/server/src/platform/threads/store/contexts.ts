import type {ToolSelector} from '@sillyrealms/contracts/plugin';
import type {ThreadRef} from '../types.js';
import {params,target,type SQL} from './sql.js';

export function contexts(sql:SQL,t:ThreadRef) {
  const args=params(t);
  const where=" FROM entries WHERE "+target+" AND type='context' AND seq BETWEEN ? AND ?";
  const identity="role AS providerId,json_extract(payload,'$.key') AS key";
  const metadata=identity+",id AS entryId,run_id AS runId,timestamp,json_extract(payload,'$.title') AS title";
  const successfulTool=`type='message' AND role='toolResult' AND ext_data->>'$.tool.status'='success'
    AND payload->>'$.message.isError'=0 AND json_type(ext_data,'$.provider.data')='object'`;
  type Identity={providerId:string;key:string|null};
  type Item=Identity & {entryId:string;runId:string;timestamp:number;title:string|null};
  return {
    contextKeys:(start:number,end:number)=>sql.all<Identity>(
      "SELECT "+identity+where+" AND json_type(payload,'$.key')='text' AND json_type(payload,'$.title')='text'",...args,start,end),
    contextRows:(start:number,end:number,tool?:ToolSelector)=>sql.all<Item & {provider?:string|null}>(
      `SELECT ${metadata}, CASE WHEN role='toolResult' THEN ext_data->'$.provider' END AS provider
       FROM entries WHERE ${target} AND seq BETWEEN ? AND ? AND (type='context'
       ${tool?`OR (${successfulTool} AND ext_data->>'$.provider.providerType'=? AND ext_data->>'$.provider.toolName'=?)`:''})
       ORDER BY seq`,...args,start,end,...tool?[tool.providerType,tool.toolName]:[]),
    contextTool:(start:number,end:number,id:string)=>sql.get<{runId:string;assistantEntryId:string;toolCallId:string}>(
      `SELECT run_id AS runId,ext_data->>'$.tool.assistantEntryId' AS assistantEntryId,
        payload->>'$.message.toolCallId' AS toolCallId FROM entries
       WHERE ${target} AND seq BETWEEN ? AND ? AND id=? AND ${successfulTool}`,...args,start,end,id),
    contextRow:(start:number,end:number,id:string)=>sql.get<Item & {content:string;detail:string|null}>(
      'SELECT '+metadata+",json_extract(payload,'$.message.content') AS content,"+
      "json_extract(payload,'$.detail') AS detail"+where+' AND id=?',...args,start,end,id),
  };
}
