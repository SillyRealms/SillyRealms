export type Node={id:string;name?:string;content:string;enabled?:boolean};
export type Definition={specVersion:'1.1';id:string;name:string;useWorld:boolean;plugins:string[];instructions:Node[];
  context:{maxContextTokens:number;maxOutputTokens:number;summaryPrompt?:string}};
