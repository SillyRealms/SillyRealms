import { useId, useLayoutEffect, useRef, useState } from 'react';
import { FileText, MessagesSquare, Pencil, PenLine, type LucideIcon } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Button } from '../../../ui/components/ui/Button.js';
import { Field, Input, Textarea } from '../../../ui/components/ui/Field.js';
import { Modal } from '../../../ui/components/ui/Modal.js';
import { formatNumber } from '../../../ui/i18n/format.js';
import type { Definition } from '../../client/agent-definitions.js';
import styles from './Agents.module.css';

type Context = Definition['context'];

function TokenLimit({ icon: Icon, label, hint, value, onChange }: {
  icon: LucideIcon; label: string; hint: string; value: number; onChange: (value: number) => void;
}) {
  const { t } = useTranslation('agents');
  const description = useId();
  const [focused, setFocused] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  useLayoutEffect(() => {
    // Select after removing grouping separators so the first paste replaces the whole limit.
    if (focused) input.current?.select();
  }, [focused]);
  return (
    <label className={styles.setting}>
      <span className={styles.settingIcon}><Icon aria-hidden size={20} /></span>
      <strong>{label}</strong>
      <span className={styles.hint} id={description}>{hint}</span>
      <span className={styles.amount}>
        <Input
          ref={input}
          aria-label={label}
          aria-describedby={description}
          inputMode="numeric"
          aria-invalid={!value}
          value={value ? (focused ? String(value) : formatNumber(value)) : ''}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          onChange={(event) => {
            const raw = event.target.value;
            if (!/^\d*$|^\d{1,3}(,\d{3})+$/.test(raw)) return;
            const next = Number(raw.replaceAll(',', ''));
            if (Number.isSafeInteger(next)) onChange(next);
          }}
        />
        <span aria-hidden="true">tokens</span>
      </span>
      {!value && <span className={styles.invalid} role="alert">{t('positiveLimit')}</span>}
    </label>
  );
}

function SummaryPromptDialog({ initialValue, onApply, onClose }: {
  initialValue: string; onApply: (value: string) => void; onClose: () => void;
}) {
  const { t } = useTranslation('agents');
  const [content, setContent] = useState(initialValue);
  return (
    <Modal size="editor" title={t('editSummary')} onClose={onClose} footer={
      <>
        <Button onClick={onClose}>{t('cancel')}</Button>
        <Button variant="primary" onClick={() => onApply(content)}>{t('apply')}</Button>
      </>
    }>
      <div className={styles.promptBody}>
        <Field label={t('summaryContent')} description={t('platformPrompt')}>
          <Textarea className={styles.editor} spellCheck={false} placeholder={t('summaryHint')}
            value={content} onChange={event => setContent(event.target.value)} />
        </Field>
        <span className={styles.characterCount}>{t('characters', { count: Array.from(content).length })}</span>
      </div>
    </Modal>
  );
}

export function AgentContext({ context, onChange }: { context: Context; onChange: (context: Context) => void }) {
  const { t } = useTranslation('agents');
  const [editing, setEditing] = useState(false);
  function applyPrompt(value: string) {
    const next = { ...context };
    if (value.trim()) next.summaryPrompt = value;
    else delete next.summaryPrompt;
    onChange(next);
    setEditing(false);
  }
  return (
    <section className={styles.configuration}>
      <h3>{t('context')}</h3>
      <div className={styles.group}>
        <div className={styles.budgets}>
          <TokenLimit icon={MessagesSquare} label={t('maxContextTokens')} hint={t('inputHint')}
            value={context.maxContextTokens} onChange={maxContextTokens => onChange({ ...context, maxContextTokens })} />
          <TokenLimit icon={PenLine} label={t('maxOutputTokens')} hint={t('outputHint')}
            value={context.maxOutputTokens} onChange={maxOutputTokens => onChange({ ...context, maxOutputTokens })} />
        </div>
        <div className={styles.setting}>
          <span className={styles.settingIcon}><FileText aria-hidden size={20} /></span>
          <strong>{t('summaryPrompt')}</strong>
          <Button className={styles.edit} variant="ghost" size="compact" icon={<Pencil size={14} />}
            aria-haspopup="dialog" onClick={() => setEditing(true)}>{t('edit')}</Button>
          <p className={styles.summaryPreview}>{context.summaryPrompt || t('defaultPrompt')}</p>
        </div>
      </div>
      {editing && <SummaryPromptDialog initialValue={context.summaryPrompt ?? ''}
        onApply={applyPrompt} onClose={() => setEditing(false)} />}
    </section>
  );
}
