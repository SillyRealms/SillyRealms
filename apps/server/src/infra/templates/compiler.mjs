import ejs from 'ejs';
import {parse} from 'acorn';

export const maxOutputBytes=4*1024*1024;
const cache=new Map();
let size=0;
export const compileTemplate=source=>compile(source).code;
export const dependencies=source=>compile(source).paths;

function compile(source){
  if(cache.has(source))return cache.get(source);
  const template=new ejs.Template(source,{compileDebug:true});
  const header='"use strict";\n';
  // EJS emits JS wrappers around scriptlets. Map their offsets back to the
  // original tokens so matching names in prose, strings or comments do not
  // move diagnostics. Retain only the generated code and dependency paths.
  const ranges=[],lines=[0],scan=template.scanLine;
  for(let i=0;i<source.length;i++)if(source[i]==='\n')lines.push(i+1);
  let cursor=0;
  template.scanLine=function(token){
    const mode=this.mode,offset=this.source.length;
    const start=source.indexOf(token,cursor);
    if(start>=0)cursor=start+token.length;
    scan.call(this,token);
    if(start<0||!['raw','eval','escaped'].includes(mode)||this.source.length===offset)return;
    const code=token.trimEnd().replace(/;$/,'');
    if(!code)return;
    const generated=this.source.indexOf(code,offset);
    if(generated>=0)ranges.push({start:generated+header.length,original:start});
  };
  function floor(list,value,key){
    let lo=0,hi=list.length;
    while(lo<hi){
      const mid=(lo+hi)>>>1;
      if(key(list[mid])<=value)lo=mid+1;else hi=mid;
    }
    return lo-1;
  }
  function locate(offset){
    const range=ranges[floor(ranges,offset,r=>r.start)];
    const at=range?range.original+offset-range.start:0;
    const index=floor(lines,at,n=>n);
    return {line:index+1,column:at-lines[index]+1};
  }
  template.generateSource();
  const body=header+template.source;
  let result;
  try{
    result=instrument(body,locate,parse(body,{ecmaVersion:'latest',locations:true}));
  }catch(error){
    const lines=body.split('\n').slice(0,error.loc?.line);
    const mark=lines.findLastIndex(line=>/^\s*; __line = \d+$/.test(line));
    const line=mark<0?1:Number(lines[mark].split('=').at(-1));
    throw new SyntaxError('line '+line+': '+error.message);
  }
  const weight=source.length+result.code.length;
  if(size+weight>1024*1024||cache.size>=512){cache.clear();size=0;}
  if(weight<=1024*1024){cache.set(source,result);size+=weight;}
  return result;
}

function declare(node,locals){
  if(!node)return;
  switch(node.type){
    case 'Identifier':locals.add(node.name);break;
    case 'RestElement':declare(node.argument,locals);break;
    case 'AssignmentPattern':declare(node.left,locals);break;
    case 'ObjectPattern':for(const p of node.properties)declare(p.value??p,locals);break;
    case 'ArrayPattern':for(const item of node.elements)declare(item,locals);break;
    case 'VariableDeclaration':for(const d of node.declarations)declare(d.id,locals);break;
    case 'FunctionDeclaration':case 'ClassDeclaration':declare(node.id,locals);break;
  }
}

// Keep method receivers and short circuiting in the guest. Only value reads are
// replaced. Computed indices are thunks, evaluated once, in the original order.
function instrument(body,locate,tree){
  const paths=[];
  function visit(node,locals,parent,position){
    const edits=[];
    if(node.type==='Program'||node.type==='BlockStatement'){
      locals=new Set(locals);
      for(const item of node.body)declare(item,locals);
    }else if(node.params||node.type==='CatchClause'||node.type.startsWith('For')){
      locals=new Set(locals);
      for(const item of node.params??[])declare(item,locals);
      declare(node.param??node.init??node.left,locals);
    }
    let root=node;
    const chain=[];
    while(root.type==='MemberExpression'){chain.unshift(root);root=root.object;}
    if(root.type==='Identifier'&&['world','state','variables','providers'].includes(root.name)&&!locals.has(root.name)
      &&!(parent?.type==='Property'&&position==='key'&&!parent.computed)
      &&!(parent?.type==='MemberExpression'&&position==='property'&&!parent.computed)){
      const {line,column}=locate(root.start);
      const prefix=[root.name];
      for(const m of chain){
        const key=m.computed?m.property.value:m.property.name;
        if(typeof key!=='string'&&!Number.isSafeInteger(key))break;
        prefix.push(key);
      }
      if(root.name==='providers'||root.name==='variables'&&
        (typeof prefix[1]!=='string'||!(/^[a-z0-9][a-z0-9_-]*\/[a-z0-9][a-z0-9_-]*$/).test(prefix[1])))
        throw new SyntaxError('Invalid template root or plugin ID at '+line+':'+column);
      const receiver=parent?.callee===node;
      if(receiver&&prefix.length===chain.length+1)prefix.pop();
      paths.push(Object.freeze(prefix));
      const optional=chain.some(m=>m.optional)||parent?.test===node||parent?.type==='LogicalExpression'&&parent.left===node
        ||parent?.type==='UnaryExpression'||['==','===','!=','!=='].includes(parent?.operator)||parent?.optional;
      const tail=receiver?chain.pop():undefined;
      const key=m=>m.computed?'()=>('+visit(m.property,locals,m,'property')+')':JSON.stringify(m.property.name);
      const result='__read('+JSON.stringify(root.name)+',['+chain.map(key).join(',')+'],'+Boolean(optional)+','+line+','+column+')';
      if(tail)return result+(tail.optional?'?.':'')+(tail.computed?'['+visit(tail.property,locals,tail,'property')+']':(tail.optional?'':'.')+tail.property.name);
      return parent?.shorthand?root.name+':'+result:result;
    }
    const add=(child,position)=>{
      if(!child?.type)return;
      if(node.shorthand&&position==='key')return;
      let value=visit(child,locals,node,position);
      if(node.callee?.name==='__append'&&position==='arguments'&&child.type!=='Literal')value='__interpolate(()=>('+value+'))';
      edits.push([child.start,child.end,value]);
    };
    for(const [key,child] of Object.entries(node)){
      if(Array.isArray(child))child.forEach(item=>add(item,key));
      else add(child,key);
    }
    let result='',offset=node.start;
    for(const [start,end,replacement] of edits.sort((a,b)=>a[0]-b[0])){
      result+=body.slice(offset,start)+replacement;offset=end;
    }
    return result+body.slice(offset,node.end);
  }
  return {code:visit(tree,new Set()),paths:Object.freeze(paths)};
}
