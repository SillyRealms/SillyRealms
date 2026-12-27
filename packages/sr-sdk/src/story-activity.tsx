import React,{useState} from 'react';
import type {RunView} from '@sillyrealms/contracts/session-events';
import {useReadingScroll} from './reading-viewport.js';
import {ActivityIcon} from './activity-icon.js';
import {useRuntime} from './runtime.js';

const segmenter =
  typeof Intl.Segmenter === 'function' ? new Intl.Segmenter(undefined, { granularity: 'grapheme' }) : null;
const staggerMs = 60,
  revealMs = 400,
  pauseMs = 200;

function waitingText(text: string) {
  const characters = segmenter ? Array.from(segmenter.segment(text), (item) => item.segment) : [text];
  const shineDelay = Math.max(0, characters.length - 1) * staggerMs + revealMs + pauseMs;
  const glyphs = (reveal: boolean) =>
    characters.map((character, index) =>
      /^(?:\r\n|[\r\n\u2028\u2029])$/u.test(character) ? (
        <br key={index} />
      ) : (
        <span
          key={index}
          className={'sr-loading-glyph' + (reveal ? ' sr-loading-char' : '')}
          style={reveal ? ({ '--sr-loading-char-delay': index * staggerMs + 'ms' } as React.CSSProperties) : undefined}
        >
          {character}
        </span>
      )
    );
  return (
    <span className="sr-loading-text">
      <span className="sr-loading-accessible">{text}</span>
      <span
        key={text}
        className="sr-loading-visual"
        aria-hidden="true"
        style={
          {
            '--sr-loading-shine-delay': shineDelay + 'ms',
            '--sr-loading-reveal-duration': revealMs + 'ms',
          } as React.CSSProperties
        }
      >
        <span className="sr-loading-reveal">{glyphs(true)}</span>
        <span className="sr-loading-shine">{glyphs(false)}</span>
      </span>
    </span>
  );
}

function Reasoning({ text, live }: { text: string; live: boolean }) {
  const {activityLabel}=useRuntime();
  const [tracking,setTracking]=useState(false);
  const {viewport,flow}=useReadingScroll(tracking&&live);
  return (
    <details className="sr-reasoning" onToggle={event=>{
      setTracking(event.currentTarget.open);
      if(event.currentTarget.open&&!live&&viewport.current)viewport.current.scrollTop=0;
    }}>
      <summary><ActivityIcon kind="spark"/>{live ? waitingText(activityLabel('thinking')) : activityLabel('complete')}</summary>
      <div ref={viewport} tabIndex={0} className="sr-reasoning-content"><div ref={flow}>{text}</div></div>
    </details>
  );
}

function ToolActivity({run}:{run:RunView}){
  const {activityLabel:label,renderToolDetail}=useRuntime();
  const [selected,select]=useState<string>();
  const {tools}=run;
  const running=tools.some(tool=>tool.status==='running');
  const failed=tools.filter(tool=>tool.status==='failed').length;
  const interrupted=tools.filter(tool=>tool.status==='interrupted').length;
  const title=[running?label('running'):label('calls',tools.length),
    failed&&label('failures',failed),interrupted&&label('interruptions',interrupted)].filter(Boolean).join(' · ');
  return <>
    <details className="sr-tools">
      <summary aria-live="polite"><ActivityIcon kind="wrench"/>{title}</summary>
      <ol>{tools.map(tool=>{
        const id=tool.status==='running'?undefined:tool.resultEntryId;
        return <li key={JSON.stringify([tool.assistantEntryId,tool.toolCallId])}>
          <button type="button" className="sr-tool" data-status={tool.status}
            disabled={!id||!renderToolDetail} aria-haspopup="dialog"
            aria-label={tool.label+' · '+label(tool.status)} onClick={()=>select(id)}>
            <ActivityIcon kind={tool.status}/>
            <span>{tool.label}</span>
            {id&&renderToolDetail&&<ActivityIcon kind="open"/>}
          </button>
        </li>;
      })}</ol>
    </details>
    {selected&&renderToolDetail?.(run,selected,()=>select(undefined))}
  </>;
}

export function StoryActivity({run}:{run:RunView}){
  const reasoning=run.messages.flatMap(m=>m.role==='assistant'&&m.reasoning_content?[m.reasoning_content]:[]);
  if(!reasoning.length&&!run.tools.length)return null;
  const last=run.messages.at(-1);
  const live=last?.role==='assistant'&&last.status==='streaming'&&!!last.reasoning_content&&!last.content;
  return <div className="sr-activity">
    {!!reasoning.length&&<Reasoning text={reasoning.join('\n\n')} live={live}/>}
    {!!run.tools.length&&<ToolActivity run={run}/>}
  </div>;
}
