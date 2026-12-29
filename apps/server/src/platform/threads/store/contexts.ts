import type {ThreadRef} from '../types.js';
import {params,target,type SQL} from './sql.js';

export function contexts(sql:SQL,t:ThreadRef) {
  const args=params(t);
  const where=" FROM entries WHERE "+target+" AND type='context' AND seq BETWEEN ? AND ?";
  const identity="role AS providerId,json_extract(payload,'$.key') AS key";
  const metadata=identity+",id AS entryId,run_id AS runId,timestamp,json_extract(payload,'$.title') AS title";
  type Identity={providerId:string;key:string|null};
  type Item=Identity & {entryId:string;runId:string;timestamp:number;title:string|null};
  return {
    references:(start:number,end:number,kind:string,id:string,refs:readonly string[])=>sql.all<{refId:string}>(
      `SELECT DISTINCT json_extract(r.value,'$.refId') AS refId
       FROM entries, json_each(entries.payload,'$.references') r
       WHERE ${target} AND entries.type='message' AND role='toolResult' AND seq BETWEEN ? AND ?
       AND json_extract(ext_data,'$.tool.status')='success' AND json_extract(payload,'$.message.isError')=0
       AND json_extract(r.value,'$.providerType')=? AND json_extract(r.value,'$.providerId')=?
       AND json_extract(r.value,'$.refId') IN (SELECT value FROM json_each(?))`,...args,start,end,kind,id,JSON.stringify(refs)),
    contextKeys:(start:number,end:number)=>sql.all<Identity>(
      "SELECT "+identity+where+" AND json_type(payload,'$.key')='text' AND json_type(payload,'$.title')='text'",...args,start,end),
    contextRows:(start:number,end:number)=>sql.all<Item>(
      'SELECT '+metadata+where+' ORDER BY seq',...args,start,end),
    contextRow:(start:number,end:number,id:string)=>sql.get<Item & {content:string;detail:string|null}>(
      'SELECT '+metadata+",json_extract(payload,'$.message.content') AS content,"+
      "json_extract(payload,'$.detail') AS detail"+where+' AND id=?',...args,start,end,id),
  };
}
