import { AlertTriangle, Info } from 'lucide-react';
import { Badge, SENTENCE_STATUS, TrustBadge } from './ui.jsx';
import { pct } from '../lib/format.js';

// Sentence-by-sentence verification breakdown, shared by chat answers and the Trust Probe.
export default function TrustReport({ trust, onOpenRef, compact }) {
  if (!trust) return null;
  const c = trust.counts || {};
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <TrustBadge level={trust.level} coverage={trust.coverage} size="lg" />
        <span className="text-xs text-fg-3">
          {c.supported || 0} supported · {c.partial || 0} partial · {c.unsupported || 0} unsupported · {c.noEvidence || 0} without code evidence
          {c.abstained ? ` · ${c.abstained} declined` : ''}
        </span>
      </div>
      {trust.warnings?.length > 0 && (
        <ul className="space-y-1.5">
          {trust.warnings.map((w, i) => (
            <li key={i} className={`flex gap-2 text-[13px] rounded-lg border px-3 py-2 ${w.type === 'unsupported' ? 'bg-bad/10 border-bad/30 text-[#f8c4cc]' : 'bg-warn/10 border-warn/30 text-[#f6dcae]'}`}>
              {w.type === 'unsupported' ? <AlertTriangle size={14} className="mt-0.5 shrink-0" /> : <Info size={14} className="mt-0.5 shrink-0" />}
              <span>
                <strong>{w.type === 'unsupported' ? 'Unsupported: ' : 'Missing context: '}</strong>
                {w.message.replace(/`/g, '')}
              </span>
            </li>
          ))}
        </ul>
      )}
      {!compact && (
        <ol className="space-y-1.5">
          {trust.sentences?.map((s, i) => {
            const st = SENTENCE_STATUS[s.status];
            const Icon = st.icon;
            return (
              <li key={i} className="rounded-lg border border-line bg-ink-2 px-3 py-2">
                <div className="flex items-start gap-2">
                  <Badge tone={st.tone} className="shrink-0 mt-0.5">
                    <Icon size={11} />
                    {st.label}
                  </Badge>
                  <span className="text-[13px] text-fg-2">{s.text.replace(/\*\*/g, '').replace(/`/g, '')}</span>
                </div>
                {(s.identifiers?.length > 0 || s.citations?.length > 0 || s.relations?.length > 0) && (
                  <div className="flex flex-wrap gap-1.5 mt-2 pl-1">
                    {s.citations?.map((n) => (
                      <span key={`c${n}`} className="text-[11px] text-fg-3">
                        cites [{n}]
                      </span>
                    ))}
                    {s.identifiers?.map((id) => (
                      <button
                        key={id.ident}
                        disabled={!id.ref}
                        onClick={() => id.ref && onOpenRef?.(id.ref)}
                        className={`font-mono text-[11px] px-1.5 py-px rounded border ${id.status === 'verified' ? 'border-ok/30 text-ok bg-ok/5 hover:bg-ok/15' : 'border-bad/40 text-bad bg-bad/5'} ${id.ref ? 'cursor-pointer' : 'cursor-default'}`}
                        title={id.status === 'verified' ? `Found in index (${id.type})${id.ref ? ': click to open' : ''}` : 'Not found in the index'}
                      >
                        {id.status === 'verified' ? '✓' : '✗'} {id.ident}
                      </button>
                    ))}
                    {s.relations?.map((r, k) => (
                      <button key={`r${k}`} onClick={() => r.ref && onOpenRef?.(r.ref)} className={`text-[11px] px-1.5 py-px rounded border ${r.ok ? 'border-ok/30 text-ok' : 'border-bad/40 text-bad'}`}>
                        {r.ok ? '✓' : '✗'} {r.a} {r.kind === 'calls' ? '→' : '←'} {r.b} (call graph)
                      </button>
                    ))}
                  </div>
                )}
              </li>
            );
          })}
        </ol>
      )}
      {compact && <div className="text-xs text-fg-3">Evidence coverage {pct(trust.coverage)}</div>}
    </div>
  );
}
