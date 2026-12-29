import {ServerError} from './http.js';
export type Receive=(event:string,data:unknown)=>void;
export function streamError({errorCode,errorMessage}:{errorCode:string;errorMessage?:string}){
  return new ServerError(errorCode==='TEMPLATE_VARIABLE_MISSING'&&errorMessage?.startsWith(errorCode+' · ')?errorMessage:errorCode);
}
export async function open(response:Response){
  if(!response.ok||!response.body||!response.headers.get('content-type')?.startsWith('text/event-stream')){
    const body=await response.json();
    if(body.success===false&&body.errorCode)throw streamError(body);
    throw Error('STREAM_UNAVAILABLE');
  }
  const reader=response.body.pipeThrough(new TextDecoderStream()).getReader();
  return async (receive:Receive)=>{
    let pending='';
    try{
      while(true){
        const part=await reader.read();
        if(part.done)break;
        pending+=part.value;
        const chunks=pending.split(/\r?\n\r?\n/);pending=chunks.pop()!;
        for(const chunk of chunks){
          const lines=chunk.split(/\r?\n/),event=lines.find(l=>l.startsWith('event:'))?.slice(6).trim();
          if(event)receive(event,JSON.parse(lines.filter(l=>l.startsWith('data:')).map(l=>l.slice(5)).join('\n')));
        }
      }
    }finally{await reader.cancel().catch(()=>{});}
  };
}
