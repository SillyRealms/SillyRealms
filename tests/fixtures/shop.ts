import {buffer} from 'node:stream/consumers';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {ZipFile} from '@sillyrealms/server/testing';
import {card} from './world.js';

// Keep the external acceptance sample optional and out of the application distribution.
export function innBundle(){
  const dir=process.env.SR_TEST_WORLDS;
  return dir?readFile(join(dir,'小饭馆-SR-1.5.1.zip')):shopFixture();
}

// A minimal UI and persistence fixture. No external world assets or scripts.
export async function shopFixture(){
  const {data,specVersion}=card('sr-world-xiaofanguan','小饭馆');
  const components={
    Intro:`import {useSRWorld} from '@sillyrealms/sdk'
      export default function Introduction(){
        const world=useSRWorld();
        if(world.openingId!==undefined||world.userCharacterId!==undefined||!world.name||world.characters[0].id!=='keeper')throw Error('Invalid introduction')
        return <div className="inn-intro">测试世界</div>
      }`,
    Sign:'export default ()=> <header>测试商店</header>',
    InnLedger:`import {useState} from 'react';
      export default function Ledger(){
        const [show,toggle]=useState(false);
        return <section aria-label="饭馆账本"><strong>饭馆账本</strong>
          <button onClick={()=>toggle(!show)}>角色</button>{show && <p>掌柜和姐妹俩</p>}</section>
      }`,
  };
  const run=['money','reputation','businessDay'].map(id=>({id,type:'number',value:1,description:'Test '+id,rules:{[id]:'update'}}));
  const world={specVersion,data:{...data,
    characters:[{id:'keeper',name:'店员',userSelectable:true}],
    openings:[{id:'morning-service',name:'小馆开门',userCharacterIds:['keeper'],content:'测试街景。对面的包子铺刚刚开门。'}],
    presentation:{type:'component',component:'Intro'},
    lorebook:[{id:'martial-world',prompt:'测试武力体系',load:{mode:'onMention',keywords:['武学']}},
      {id:'manual',prompt:'店铺手册',load:{mode:'onDemand',description:'营业说明'}}],
    state:{run:[...run,{id:'isOpen',type:'boolean',value:true,description:'open',rules:{isOpen:'update'}},
      ...['orders','inventory'].map(id=>({id,type:'json',value:[{count:1}],description:'Test '+id,rules:{[id]:'list',[id+'[].count']:'quantity'}}))]},
    ui:{components:Object.keys(components).map(id=>({id,path:'sr-asset://components/'+id+'.tsx'})),
      slots:[{id:'inn-header',slot:'header',name:'饭馆招牌',component:'Sign'},
        {id:'inn-ledger',slot:'sidebar.right',name:'饭馆账本',component:'InnLedger'}]},
  }};
  const zip=new ZipFile(),result=buffer(zip.outputStream);
  zip.addBuffer(Buffer.from(JSON.stringify(world)),'world.json');
  for(const [id,source] of Object.entries(components))zip.addBuffer(Buffer.from(source),'components/'+id+'.tsx');
  zip.end();
  return result;
}
