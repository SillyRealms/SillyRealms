import type {RunAPI} from './types.js';
import type {useInvoke} from './invoke.js';

export type DataReader=Pick<RunAPI,'getData'|'queryData'>;
export function dataReader(invoke:ReturnType<typeof useInvoke>,sessionId?:string):DataReader{
  function target(input:object){
    if('sessionId' in input)throw Error('INVALID_REQUEST');
    return sessionId===undefined?input:{...input,sessionId};
  }
  return {
    getData:(input,o)=>invoke('runData.get',target(input),o),
    queryData:(input,o)=>invoke('runData.query',target(input),o),
  };
}
