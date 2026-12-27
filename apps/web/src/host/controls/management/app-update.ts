import {useEffect,useRef,useState} from 'react';
import type {UpdateView} from '@sillyrealms/contracts/app-update';
import {api,json} from '../../client/request.js';
import {randomId} from '../../../ui/random-id.js';

const base='/app-update';
export function useAppUpdate(){
  const [view,setView]=useState<UpdateView>();
  const [manual,setManual]=useState(false);
  const [offline,setOffline]=useState(false);
  const [posting,setPosting]=useState(false);
  const channel=useRef<BroadcastChannel|null>(null);
  const seq=useRef(0);
  const sending=useRef(false);
  useEffect(()=>{
    const controller=new AbortController();
    const {signal}=controller;
    const bus=typeof BroadcastChannel!=='undefined'?new BroadcastChannel('sr-app-update'):null;
    channel.current=bus;
    async function read(){
      if(sending.current)return;
      const id=++seq.current;
      try{
        let result=await api<UpdateView>(base,{signal});
        if(id!==seq.current)return;
        setView(result);
        if(result.phase==='checking')result=await api<UpdateView>(base+'?wait=1',{signal});
        if(id===seq.current){setView(result);setOffline(false);}
      }catch{if(!signal.aborted&&id===seq.current)setOffline(true);}
    }
    if(bus)bus.onmessage=()=>void read();
    void read();
    return ()=>{controller.abort();bus?.close();channel.current=null;seq.current++;};
  },[]);
  useEffect(()=>{
    if(!view?.task||posting)return;
    const controller=new AbortController();
    let timer:number;
    async function tick(){
      const id=++seq.current;
      try{
        const result=await api<UpdateView>(base,{signal:controller.signal});
        if(id===seq.current){setView(result);setOffline(false);}
        if(!result.task)return;
      }catch{if(!controller.signal.aborted)setOffline(true);}
      if(!controller.signal.aborted)timer=window.setTimeout(tick,400);
    }
    timer=window.setTimeout(tick,300);
    return ()=>{controller.abort();window.clearTimeout(timer);};
  },[view?.task,posting]);
  async function send(action:'check'|'upgrade'|'cancel',data:object){
    if(sending.current)return;
    sending.current=true;
    setPosting(true);
    const id=++seq.current;
    if(action==='check')setManual(true);
    try{
      const result=await api<UpdateView>(base+'/'+action,{method:'POST',body:json(data)});
      if(id===seq.current){setView(result);setOffline(false);channel.current?.postMessage('refresh');}
      return result;
    }catch{
      setOffline(true);
      try{const status=await api<UpdateView>(base);if(id===seq.current)setView(status);}catch{/* Keep the last local snapshot. */}
    }finally{sending.current=false;setPosting(false);}
    return undefined;
  }
  return {view,manual,offline,posting,check:()=>send('check',{}),
    upgrade:(candidate:string,open=false)=>send('upgrade',{candidate,open,requestId:randomId()}),
    cancel:(task:string)=>send('cancel',{task})};
}
