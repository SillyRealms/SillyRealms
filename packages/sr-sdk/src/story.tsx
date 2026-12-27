import React from 'react';
import {StoryActivity} from './story-activity.js';
import {PreserveReading,ReadingViewport} from './reading-viewport.js';
import {useContext,useSyncExternalStore,useState,type ReactNode,type ButtonHTMLAttributes} from 'react';
import {useRuntime,useLive} from './runtime.js';
import type {Message,RunView} from '@sillyrealms/contracts/session-events';
import {MessageBody} from './document.js';
export {Document,MessageBody} from './document.js';
export function ComposerButton(props:ButtonHTMLAttributes<HTMLButtonElement>){
  return <button type="button" {...props} className={'sr-composer-button '+(props.className??'')}/>;
}
export function ErrorNotification({message,children,onClose}:{message?:string;children?:ReactNode;onClose?:()=>void}){
  return <div className="sr-error" role="alert">{message??children}{onClose&&<button onClick={onClose}>×</button>}</div>;
}
export type StoryItem={message:Message;runId:string};
export type StoryViewProps={
  before?:ReactNode;
  after?:ReactNode;
  renderTurnAside?:(turn:Pick<RunView,'id'|'status'>)=>ReactNode;
  renderMessage?:(item:StoryItem)=>ReactNode;
};
class BodyBoundary extends React.Component<{children:ReactNode;message:Message}>{
  state={failed:false};
  static getDerivedStateFromError(){return {failed:true};}
  render(){return this.state.failed?<MessageBody message={this.props.message}/>:this.props.children;}
}
function CustomBody({item,render}:{item:StoryItem;render:NonNullable<StoryViewProps['renderMessage']>}){return render(item);}
function Turn({run,render}:{run:RunView;render:StoryViewProps['renderMessage']}){
  const body=(message:Message)=>message.content&&(
    <article key={message.id} className={'sr-message '+message.role} data-sr-message={message.role}
      data-role={message.role} data-message={message.id} data-status={message.status}
      aria-label={message.role==='user'?'玩家':'故事'}>
      {render?<BodyBoundary message={message}><CustomBody render={render} item={{message,runId:run.id}}/></BodyBoundary>:<MessageBody message={message}/>}
    </article>
  );
  return <>
    {run.messages.filter(m=>m.role==='user').map(body)}
    <StoryActivity run={run}/>
    {run.messages.filter(m=>m.role==='assistant').map(body)}
  </>;
}
export function StoryView(props:StoryViewProps){
  const {status}=useLive();
  return <ReadingViewport generating={status==='generating'}><Messages {...props}/></ReadingViewport>;
}
function Messages({before,after,renderMessage,renderTurnAside}:StoryViewProps){
  const preserve=useContext(PreserveReading);
  const r=useRuntime();
  const page=useSyncExternalStore(r.historyWatch,r.history);
  const [loading,setLoading]=useState(false);
  return <>
    {before}<section data-sr-story="" className="sr-story"><div className="sr-chat-messages">
    {page.hasMore&&<button disabled={loading} onClick={()=>{
      preserve();setLoading(true);
      r.earlier().catch(e=>{r.report(e);}).finally(()=>setLoading(false));
    }}>更早的轮次</button>}
    {!page.items.length&&<div className="sr-empty">从一句话开始故事</div>}
    {[...page.items].reverse().map(run=>{
      const messages=<Turn render={renderMessage} run={run}/>;
      return <section className="sr-turn" key={run.id} data-run={run.id}>
        {renderTurnAside?<div className="sr-turn-row">
          <div className="sr-turn-body">{messages}</div>
          {renderTurnAside({id:run.id,status:run.status})}
        </div>:messages}
        {run.finishedAt!==null&&r.renderActions?.(run)}
        {run.status==='stopped'&&<small>{run.stopReason}</small>}
      </section>;
    })}
    </div></section>{after}
  </>;
}
