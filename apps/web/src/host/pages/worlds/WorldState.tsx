import {ErrorNotice} from '../../../ui/app/ui.js';
import {errorMessage} from '../../../ui/i18n/errors.js';
import {useTranslation} from 'react-i18next';
import {useEffect, useMemo, useState, type ReactNode} from 'react';
import {ChevronLeft, ChevronRight, ListTree} from 'lucide-react';
import type {Opening} from './api/worlds.js';
import type {StateSchema, StateScope} from './state-validation.js';
import {Button, RowButton} from '../../../ui/components/ui/Button.js';
import {Modal} from '../../../ui/components/ui/Modal.js';
import {openingValues, describeWorldState, shouldEnterStateDetail, stateDescriptionLabel, type OpeningNode, type StateDescriptionNode} from './state-description.js';
import {InfoHelp} from '../../../ui/components/ui/InfoHelp.js';
import {useStateNavigation} from './StateBrowser.js';
import styles from './StateBrowser.module.css';

type StateNode = StateDescriptionNode | OpeningNode;
type StateGroup = {scope: StateScope; nodes: StateNode[]};

function StateName({node}: {node: StateNode}) {
  const {t} = useTranslation('worlds');
  const typeLabels: Record<StateNode['type'], string> = {
    string: t('string'), number: t('number'), boolean: t('boolean'), json: 'JSON', object: t('object'),
    array: t('array'), null: t('null'), mixed: t('mixed'), unknown: t('unspecified'),
  };
  return <span className={styles.stateName}><span>{stateDescriptionLabel(node)}</span><span className={styles.stateType}>{typeLabels[node.type]}</span></span>;
}

function StateDescription({node}: {node: StateNode}) {
  return <>
    {node.description && <p className={styles.description}>{node.description}</p>}
    {node.rootRule && <p className={styles.description}>{node.rootRule}</p>}
  </>;
}

function OpeningValue({node: {value, count}}: {node: OpeningNode}) {
  const {t} = useTranslation('worlds');
  if (count) return <span className={styles.count}>{t('itemCount', {count})}</span>;
  const text = typeof value === 'string' && value.trim() ? value : JSON.stringify(value);
  return <span className={styles.value} data-long={text.length > 32 || text.includes('\n') || undefined}>{text}</span>;
}

const pageSize = 50;
function StateChildren({node, limit, onMore, render}: {
  node: StateNode; limit: number; onMore: () => void; render: (child: StateNode) => ReactNode;
}) {
  const {t} = useTranslation('worlds');
  const children = useMemo(() => 'value' in node ? node.children(limit) : node.children, [node, limit]);
  const remaining = 'value' in node ? node.count - children.length : 0;
  return <>
    {children.map(render)}
    {remaining > 0 && <Button variant="ghost" size="compact" onClick={onMore}>
      {t('showRemaining', {count: remaining})}
    </Button>}
  </>;
}

function StateBrowser({groups, openingName}: {groups: StateGroup[]; openingName?: string}) {
  const {t} = useTranslation('worlds');
  const scopes = {
    global: {title: t('globalState'), description: t('sharedByAllSessionsInThisWorld')},
    session: {title: t('sessionState'), description: t('storedSeparatelyForEachSession')},
    run: {title: t('runState'), description: t('storedSeparatelyForEachRun')},
  };
  const preview = openingName !== undefined;
  const {id, root, mobile, current: visit, enter, back} = useStateNavigation<{scope: StateScope; node: StateNode}>(
    groups, preview ? '[data-modal-body]' : '[data-world-content]');
  const current = visit?.data;
  // Keep the visible item count when a narrow screen drills into a child and back.
  const [expanded, setExpanded] = useState<Map<string, number>>(() => new Map());
  useEffect(() => {setExpanded(new Map());}, [groups]);
  const renderChildren = (node: StateNode, scope: StateScope, depth: number) => {
    const identity = scope + ':' + node.path;
    const limit = expanded.get(identity) ?? pageSize;
    return <StateChildren node={node} limit={limit}
      onMore={() => setExpanded(previous => new Map(previous).set(identity, limit + pageSize))}
      render={child => renderNode(child, scope, depth, stateDescriptionLabel(node))}/>;
  };
  const renderNode = (node: StateNode, scope: StateScope, depth: number, parentLabel: string): ReactNode => {
    const identity = scope + ':' + node.path;
    const triggerId = id + ':' + identity, panelId = triggerId + ':content';
    const hasChildren = ('value' in node ? node.count : node.children.length) > 0;
    const drill = hasChildren && shouldEnterStateDetail(mobile, depth);
    const open = expanded.has(identity);
    const heading = <><StateName node={node}/>{'value' in node && <OpeningValue node={node}/>}</>;
    const action = preview ? drill ? 'viewPath' : open ? 'collapsePath' : 'expandPath'
      : open && !drill ? 'collapseDescription' : 'expandDescription';
    return <div className={styles.node} key={node.path}>
      {hasChildren ? <RowButton className={styles.nodeHeading} id={triggerId}
          aria-label={t(action, {path: node.path})}
          aria-expanded={drill ? undefined : open} aria-controls={drill ? undefined : panelId} onClick={() => {
            if (drill) {enter({scope, node}, parentLabel); return;}
            setExpanded(previous => {
              const next = new Map(previous);
              if (next.has(identity)) next.delete(identity);
              else next.set(identity, pageSize);
              return next;
            });
          }}>
          <ChevronRight aria-hidden="true" size={16}/>
          {heading}
      </RowButton> : <div className={styles.nodeHeading}>{heading}</div>}
      <StateDescription node={node}/>
      {hasChildren && !drill && <div id={panelId} hidden={!open} className={styles.children}>
        {open && renderChildren(node, scope, depth + 1)}
      </div>}
    </div>;
  };
  return <div ref={root} className={styles.browser} data-preview={preview || undefined}>
    {current ? <section className={styles.stateScope} data-scope={current.scope}>
      <Button variant="text" size="compact" icon={<ChevronLeft size={16}/>} onClick={back}>{t('worlds:backTo',{name:visit.parentLabel})}</Button>
      <div className={styles.detailHeading}>
        <h3><StateName node={current.node}/></h3>
        <p>{openingName ?? scopes[current.scope].title} · {current.node.path}</p>
        <StateDescription node={current.node}/>
      </div>
      {renderChildren(current.node, current.scope, 0)}
    </section> : groups.map(group => <section key={group.scope} className={styles.stateScope} data-scope={group.scope}>
      <div className={styles.scopeHeading + ' ' + styles.headingWithInfo}>
        <h3>{openingName ?? scopes[group.scope].title}</h3>
        {!preview && <InfoHelp id={id + ':scope:' + group.scope} label={t('worlds:viewDescription', {path: scopes[group.scope].title})} text={scopes[group.scope].description}/>}
      </div>
      {group.nodes.map(node => renderNode(node, group.scope, 0, scopes[group.scope].title))}
    </section>)}
  </div>;
}

export function WorldState({state}: {state: StateSchema | undefined}) {
  const {t} = useTranslation('worlds');
  const result = useMemo(() => {
    try {return {groups: describeWorldState(state), error: null};}
    catch (reason) {return {groups: [], error: {reason}};}
  }, [state]);
  if (result.error) return <ErrorNotice message={t('stateDescriptionsForThisWorldAreCurrently')+' · '+errorMessage(result.error.reason,'worlds:couldNotValidateState')}/>;
  if (!result.groups.length) return <p>{t('thisWorldHasNoStateToDisplay')}</p>;
  return <StateBrowser groups={result.groups}/>;
}

function OpeningPreview({schema, opening}: {schema: StateSchema; opening: Opening}) {
  const {t} = useTranslation('worlds');
  const groups = useMemo<StateGroup[] | null>(() => {
    try {return [{scope: 'run', nodes: openingValues(schema, opening.state?.run)}];}
    catch {return null;}
  }, [schema, opening]);
  if (!groups) return <ErrorNotice message={t('couldNotValidateState')}/>;
  return <StateBrowser groups={groups} openingName={opening.name}/>;
}

export function OpeningState({schema, opening}: {schema: StateSchema | null; opening: Opening}) {
  const {t} = useTranslation('worlds');
  const [open, setOpen] = useState(false);
  if (!schema?.run?.length) return null;
  return <>
    <Button data-action="opening-state" size="compact" icon={<ListTree size={16}/>} aria-haspopup="dialog"
      onClick={() => setOpen(true)}>{t('previewOpeningState')}</Button>
    {open && <Modal title={t('openingState')} size="editor" onClose={() => setOpen(false)}>
      <OpeningPreview schema={schema} opening={opening}/>
    </Modal>}
  </>;
}
