import type {ThreadRef} from '../types.js';
import {params,target,type SQL} from './sql.js';

export function contexts(sql:SQL,t:ThreadRef) {
  const args=params(t);
  const where=" FROM entries WHERE "+target+" AND type='context' AND seq BETWEEN ? AND ?";
  const identity="role AS providerId,json_extract(payload,'$.key') AS key";
  const metadata=identity+",id AS entryId,run_id AS runId,timestamp,json_extract(payload,'$.title') AS title";
  type Identity={providerId:string;key:string|null};
  type Item=Identity & {entryId:string;runId:string;timestamp:number;title:string|null};
  // Old writers only accepted {message}. Never infer identity from their role or ext_data.
  const legacy="CASE WHEN json_type(payload,'$.key') IS NULL AND json_type(payload,'$.message')='object' "+
    "THEN (SELECT count(*) FROM json_each(entries.payload))=1 ELSE 0 END AS legacy";
  return {
    contextKeys:(start:number,end:number)=>sql.all<Identity>(
      "SELECT "+identity+where+" AND json_type(payload,'$.key')='text' AND json_type(payload,'$.title')='text'",...args,start,end),
    contextRows:(start:number,end:number)=>sql.all<Item & {legacy:number}>(
      'SELECT '+metadata+','+legacy+where+' ORDER BY seq',...args,start,end),
    contextRow:(start:number,end:number,id:string)=>sql.get<Item & {legacy:number;content:string;detail:string|null}>(
      'SELECT '+metadata+','+legacy+",json_extract(payload,'$.message.content') AS content,"+
      "json_extract(payload,'$.detail') AS detail"+where+' AND id=?',...args,start,end,id),
  };
}
