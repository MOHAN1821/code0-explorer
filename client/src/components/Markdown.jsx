import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { FileCode2 } from 'lucide-react';

// Renders markdown and turns [n] citation markers into clickable source chips.
export default function Markdown({ content, sources = [], onCite, activeN }) {
  const byN = new Map(sources.map((s) => [s.n, s]));
  const prepared = (content || '').replace(/\[(\d+)\](?!\()/g, (m, n) => (byN.has(Number(n)) ? `[${n}](#cite-${n})` : `\\[${n}?\\]`));
  return (
    <div className="md">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          a({ href, children }) {
            const m = href?.match(/^#cite-(\d+)$/);
            if (m) {
              const s = byN.get(Number(m[1]));
              const short = s.file.split('/').slice(-2).join('/');
              return (
                <button type="button" className={`chip mx-0.5 ${activeN === s.n ? '!bg-accent !text-white' : ''}`} title={`${s.file}:${s.startLine}-${s.endLine}`} onClick={() => onCite?.(s)}>
                  <FileCode2 size={11} />
                  {m[1]} · {short}:{s.startLine}
                </button>
              );
            }
            return (
              <a href={href} target="_blank" rel="noreferrer">
                {children}
              </a>
            );
          },
        }}
      >
        {prepared}
      </ReactMarkdown>
    </div>
  );
}
