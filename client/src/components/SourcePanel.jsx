import { useEffect, useState } from 'react';
import { X, CheckCircle2, AlertTriangle, MoveVertical, FileX, FileCode2, ExternalLink } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { api } from '../lib/api.js';
import CodeViewer from './CodeViewer.jsx';
import { IconButton, Spinner } from './ui.jsx';

const STATUS = {
  fresh: { icon: CheckCircle2, cls: 'bg-ok/10 border-ok/30 text-[#bdeed3]', tone: 'accent', title: 'Verified source' },
  'file-changed': { icon: CheckCircle2, cls: 'bg-ok/10 border-ok/30 text-[#bdeed3]', tone: 'accent', title: 'Cited lines unchanged' },
  shifted: { icon: MoveVertical, cls: 'bg-warn/10 border-warn/30 text-[#f6dcae]', tone: 'warn', title: 'Code moved' },
  changed: { icon: AlertTriangle, cls: 'bg-bad/10 border-bad/30 text-[#f8c4cc]', tone: 'bad', title: 'Changed since indexed' },
  deleted: { icon: FileX, cls: 'bg-bad/10 border-bad/30 text-[#f8c4cc]', tone: 'bad', title: 'File deleted' },
};

const ext = (f) => f.split('.').pop().toLowerCase();
const LANG = { js: 'JavaScript', jsx: 'JavaScript', mjs: 'JavaScript', cjs: 'JavaScript', ts: 'TypeScript', tsx: 'TypeScript', py: 'Python', java: 'Java', go: 'Go', rs: 'Rust', cs: 'C#', php: 'PHP', rb: 'Ruby', kt: 'Kotlin', json: 'JSON', md: 'Markdown', yml: 'YAML', yaml: 'YAML', css: 'CSS', html: 'HTML', sql: 'SQL', sh: 'Shell' };

// Opens the exact lines behind a citation and checks them against the hashes captured at index time.
export default function SourcePanel({ repoId, citation, onClose, emptyHint }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const navigate = useNavigate();

  useEffect(() => {
    if (!citation) return;
    let cancel = false;
    setData(null);
    setError(null);
    api
      .source(repoId, citation)
      .then((d) => !cancel && setData(d))
      .catch((e) => !cancel && setError(e.message));
    return () => {
      cancel = true;
    };
  }, [repoId, citation]);

  if (!citation) {
    return (
      <div className="h-full flex flex-col items-center justify-center text-center px-8 text-fg-2 gap-2">
        <div className="w-11 h-11 rounded-2xl bg-accent/15 text-accent-2 grid place-items-center">
          <FileCode2 size={20} />
        </div>
        <h3 className="font-semibold text-fg">Evidence viewer</h3>
        <p className="text-sm max-w-xs">{emptyHint || 'Click a citation like [1] in an answer to open the exact lines it came from. The lines are re-checked against the index.'}</p>
      </div>
    );
  }
  const st = data ? STATUS[data.status] : null;
  return (
    <div className="h-full flex flex-col min-h-0">
      <div className="flex items-center gap-2 px-4 py-2.5 border-b border-line min-h-[52px]">
        <FileCode2 size={15} className="text-accent-2 shrink-0" />
        <span className="font-mono text-[12.5px] truncate flex-1" title={citation.file}>
          {citation.file}
        </span>
        <span className="text-xs text-fg-3 whitespace-nowrap">L{citation.startLine}–{citation.endLine}</span>
        <IconButton icon={ExternalLink} label="Open in Explorer" onClick={() => navigate(`/explorer?file=${encodeURIComponent(citation.file)}&line=${citation.startLine}`)} />
        {onClose && <IconButton icon={X} label="Close" onClick={onClose} />}
      </div>
      {!data && !error && <Spinner label="Loading source…" className="p-4" />}
      {error && <div className="m-3 text-sm text-bad">{error}</div>}
      {st && (
        <div className={`mx-3 mt-3 flex items-start gap-2 rounded-lg border px-3 py-2 text-[13px] ${st.cls}`}>
          <st.icon size={15} className="mt-0.5 shrink-0" />
          <div>
            <strong>{st.title}.</strong> {data.message}
          </div>
        </div>
      )}
      {data?.lines?.length > 0 && (
        <CodeViewer className="flex-1 mt-2 pb-4" code={data.lines.map((l) => l.text).join('\n')} startLine={data.lines[0].n} highlight={data.highlight} tone={st?.tone} language={LANG[ext(citation.file)]} />
      )}
    </div>
  );
}
