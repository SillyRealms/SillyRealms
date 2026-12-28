import {it,expect} from 'vitest';
import {buffer} from 'node:stream/consumers';
import {ZipFile} from '@sillyrealms/server/testing';
import {browser} from '../fixtures/browser.js';
import {card,choice} from '../fixtures/world.js';
import {installZip,pack} from '../fixtures/plugins/index.js';

const scene=`
import {useSRAssets} from '@sillyrealms/sdk'
import {useState} from 'react'
export default function Scene(){
  const assets=useSRAssets(),[result,set]=useState('')
  async function run(){
    const uri='assets/config.json',source='demo/test'
    const sources=await assets.get()
    const world=await assets.get({source:'world',uri})
    const page=await assets.get({source})
    const file=page.items.find(f=>f.uri==='sr-asset://'+uri)
    const upload=await assets.write(uri,new Blob(['123']))
    const restored=await assets.get({uri:upload.uri})
    const values=await Promise.all([world,file,upload,restored].map(async asset=>{
      const data=await assets.read(asset)
      if(!(data instanceof Blob)||data.size!==asset.size||data.type!==asset.mimeType||!asset.url.startsWith('http'))throw Error('invalid file')
      return data.text()
    }))
    const direct=await assets.read(uri,source)
    set([sources.world.id,sources.plugins.some(p=>p.id===source),...values,await direct.text()].join(' '))
  }
  return <button onClick={()=>run().catch(error=>set(error.message))}>{result||'Read assets'}</button>
}
`;

it('delivers exact files and blobs across the stage bridge without reading thread contexts',async()=>{
  const {call,enter,requests,frame,errors}=await browser([]);
  const zip=new ZipFile(),body=buffer(zip.outputStream);
  zip.addBuffer(Buffer.from(JSON.stringify(card())),'world.json');
  zip.addBuffer(Buffer.from('42'),'assets/config.json');
  zip.end();
  await call('/worlds/import','POST',await body);
  await installZip(call,await pack(undefined,undefined,{'components/Widget.tsx':scene,'assets/config.json':'99'}));
  const {sessionId}=await call('/world-sessions','POST',choice);
  await enter(sessionId);
  const button=frame.getByRole('button',{name:'Read assets'});
  await button.click();
  await expect.poll(()=>frame.getByRole('button',{name:'demo true 42 99 123 123 99'}).count()).toBe(1);
  expect(requests.filter(r=>r.path.endsWith('/assets/get'))).toHaveLength(4);
  expect(requests.some(r=>r.path.includes('/contexts'))).toBe(false);
  expect(errors).toEqual([]);
},30000);
