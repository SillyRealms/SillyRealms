import {ZodError} from 'zod';
import type {Envelope} from '@sillyrealms/contracts/http';
export function ok<T>(data:T,status=200){
  return Response.json({success:true,data:data??null,errorCode:null,errorMessage:''} satisfies Envelope<T|null>,{status});
}
export function failure(error:unknown) {
  const name=error instanceof Error&&'code' in error&&typeof error.code==='string'?error.code:error instanceof Error?error.message:'';
  const code=error instanceof ZodError||error instanceof SyntaxError||error instanceof URIError?'INVALID_REQUEST':
    error instanceof Error&&error.name==='AbortError'?'CANCELLED':
    /^[A-Z][A-Z0-9_]*$/.test(name)?name:'INTERNAL_ERROR';
  const status=code==='INTERNAL_ERROR'?500:code==='SHUTDOWN'?503:/FORBIDDEN|DENIED|ORIGIN|BINDING/.test(code)?403:
    /NOT_FOUND|MISSING/.test(code)?404:/CONFLICT|IN_USE|BUSY|CONFIRMATION/.test(code)?409:code==='CANCELLED'?499:400;
  const field=error instanceof Error&&'packageField' in error?error.packageField:
    code==='INVALID_WORLD_CARD'&&error instanceof Error&&'path' in error&&typeof error.path==='string'?'world.json'+error.path.slice(1):null;
  const location=code==='TEMPLATE_VARIABLE_MISSING'&&error instanceof Error&&'location' in error?error.location:null;
  const parts=[code];
  if(Array.isArray(location))parts.push(...location.filter(Boolean).map(v=>String(v).replace(/[\r\n]/g,' ').slice(0,256)));
  else if(typeof field==='string'&&/^[\w.[\]/-]{1,300}$/.test(field)){
    parts.push(field);
    if((code==='PLUGIN_DECLARATION_MISMATCH'||code==='UNDECLARED_VARIABLE')&&error instanceof Error
      &&'exportName' in error&&typeof error.exportName==='string'&&/^[\w.-]{1,200}$/.test(error.exportName)
      &&'reason' in error&&typeof error.reason==='string'&&['missing','duplicate','undeclared','notFunction','invalid'].includes(error.reason))
      parts.push(error.exportName,error.reason);
  }
  const errorMessage=parts.join(' · ');
  return {status,body:{success:false,errorCode:code,errorMessage,data:null} satisfies Envelope<never>};
}
export function reject(error:unknown){
  const {status,body}=failure(error);
  return Response.json(body,{status});
}
