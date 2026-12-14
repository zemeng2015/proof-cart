import {useId, useRef} from 'react';
import type {EvidenceRecord} from '../../features/catalog/evidence';
import {EvidenceTime} from './evidence-time';

export function EvidenceDrawer({label, evidence}: {label: string; evidence: EvidenceRecord}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const close = useRef<HTMLButtonElement>(null);
  const title = useId();
  const source = evidence.source;
  return <span className="evidence-control"><button type="button" className="evidence-button" ref={trigger} onClick={() => {dialog.current?.showModal(); close.current?.focus();}}>Evidence for {label.toLowerCase()}</button>
    <dialog ref={dialog} className="evidence-drawer" aria-labelledby={title} onClose={() => trigger.current?.focus()}>
      <div className="drawer-header"><p className="eyebrow">Trace the fact</p><button type="button" className="secondary-button" ref={close} onClick={() => dialog.current?.close()}>Close evidence</button></div>
      <h2 id={title}>Evidence for {label.toLowerCase()}</h2>
      <p>{source.kind === 'fixture' ? 'Synthetic fixture evidence. This is not a live merchant observation.' : 'A retrieved merchant observation, not a guarantee of current availability.'}</p>
      <dl className="evidence-record"><div><dt>Source</dt><dd>{source.kind === 'fixture' ? `Synthetic fixture · ${source.dataset} · ${source.version}` : `Shopify Storefront · ${source.merchant} · API ${source.apiVersion}`}</dd></div>
        <div><dt>Market context</dt><dd>{evidence.context.market} · {evidence.context.country} · {evidence.context.language}</dd></div>
        <div><dt>Retrieved</dt><dd><EvidenceTime value={evidence.fetchedAt} /></dd></div>
        <div><dt>Subject</dt><dd>{evidence.subject.kind} · {evidence.subject.id}</dd></div><div><dt>Field</dt><dd>{evidence.fieldPath}</dd></div>
        <div><dt>Observed value</dt><dd>{typeof evidence.value === 'string' ? evidence.value : JSON.stringify(evidence.value)}</dd></div><div><dt>Evidence ID</dt><dd>{evidence.id}</dd></div>
      </dl>
    </dialog>
  </span>;
}
