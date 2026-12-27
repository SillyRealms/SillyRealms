import {readFileSync} from 'node:fs';
const template=JSON.parse(readFileSync(new URL('../../../distribution/builtin/templates/narrative-template.json',import.meta.url),'utf8')) as {
  id:string; version:string; instructions:{id:string;content:string;name?:string;enabled?:boolean}[];
  specVersion:'1.0';plugins:Record<string,never>;context:{maxContextTokens:number;maxOutputTokens:number;summaryPrompt:string};
};
export const narrative={id:'narrative',name:'标准叙事',instructions:template.instructions,
  specVersion:template.specVersion,plugins:template.plugins,context:template.context};
