export type Node={id:string;name?:string;content:string;enabled?:boolean};
export type Definition={specVersion:'1.1';id:string;name:string;useWorld:boolean;plugins:string[];instructions:Node[];
  context:{maxContextTokens:number;maxOutputTokens:number;summaryPrompt?:string}};

export function moveDependency(plugins:readonly string[],index:number,direction:1|-1){
  const next=[...plugins],target=index+direction;
  if(index>=0&&index<next.length&&target>=0&&target<next.length){
    next.splice(target,0,...next.splice(index,1));
  }
  return next;
}
