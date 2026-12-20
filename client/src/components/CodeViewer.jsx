import { useEffect, useMemo, useRef } from 'react';
import hljs from 'highlight.js/lib/common';
import { HLJS_LANG } from '../lib/format.js';

const escape = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

// Highlight a whole file once, then split into lines while keeping open <span> tags balanced.
function highlightLines(code, language) {
  const lang = HLJS_LANG[language];
  let html;
  try {
    html = lang && hljs.getLanguage(lang) ? hljs.highlight(code, { language: lang, ignoreIllegals: true }).value : escape(code);
  } catch {
    html = escape(code);
  }
  const out = [];
  let open = [];
  for (const raw of html.split('\n')) {
    const line = open.join('') + raw;
    const tags = raw.match(/<span[^>]*>|<\/span>/g) || [];
    for (const t of tags) {
      if (t === '</span>') open.pop();
      else open.push(t);
    }
    out.push(line + '</span>'.repeat(open.length));
  }
  return out;
}

export default function CodeViewer({ code, language, startLine = 1, highlight, tone = 'accent', onLineClick, markers = {}, maxHeight, className = '' }) {
  const lines = useMemo(() => highlightLines(code || '', language), [code, language]);
  const first = useRef(null);
  useEffect(() => {
    first.current?.scrollIntoView({ block: 'center' });
  }, [highlight?.start, highlight?.end, code]);
  const toneCls = { accent: 'bg-accent/15 shadow-[inset_3px_0_0_#7c5cff]', warn: 'bg-warn/10 shadow-[inset_3px_0_0_#f0b24a]', bad: 'bg-bad/10 shadow-[inset_3px_0_0_#f2667a]', ok: 'bg-ok/10 shadow-[inset_3px_0_0_#34c77b]' };
  let firstSet = false;
  return (
    <div className={`font-mono text-[12.5px] leading-[1.65] overflow-auto ${className}`} style={{ maxHeight }}>
      <table className="border-collapse min-w-full">
        <tbody>
          {lines.map((html, i) => {
            const n = startLine + i;
            const hl = highlight && n >= highlight.start && n <= highlight.end;
            const ref = hl && !firstSet ? ((firstSet = true), first) : undefined;
            const marker = markers[n];
            return (
              <tr key={n} ref={ref} className={hl ? toneCls[tone] : 'hover:bg-panel-2/60'}>
                <td
                  className={`select-none text-right pr-3 pl-3 w-12 align-top ${hl ? 'text-accent-2' : 'text-[#4e566a]'} ${onLineClick ? 'cursor-pointer hover:text-fg-2' : ''}`}
                  onClick={() => onLineClick?.(n)}
                >
                  {n}
                </td>
                <td className="w-3 align-top">{marker && <span className={`inline-block w-1.5 h-1.5 rounded-full mt-2 ${marker === 'high' ? 'bg-bad' : marker === 'medium' ? 'bg-warn' : 'bg-fg-3'}`} title="Static-analysis finding" />}</td>
                <td className="pr-6 whitespace-pre text-[#cdd3df]" dangerouslySetInnerHTML={{ __html: html || ' ' }} />
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
