import { useEffect, useRef, useState } from 'react';
import { Spinner } from './ui.jsx';

let mermaidPromise = null;
const loadMermaid = () => {
  if (!mermaidPromise) {
    mermaidPromise = import('mermaid').then((m) => {
      m.default.initialize({
        startOnLoad: false,
        theme: 'dark',
        securityLevel: 'strict',
        themeVariables: { background: '#12151c', primaryColor: '#1b202b', primaryBorderColor: '#7c5cff', primaryTextColor: '#e6e9f0', lineColor: '#5b6478', fontFamily: 'Inter, Segoe UI, sans-serif', fontSize: '16px' },
        flowchart: { htmlLabels: true, curve: 'basis' },
      });
      return m.default;
    });
  }
  return mermaidPromise;
};

export default function Mermaid({ chart, onSvg }) {
  const ref = useRef(null);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    let cancel = false;
    setLoading(true);
    setError(null);
    loadMermaid()
      .then((m) => m.render(`m${Math.random().toString(36).slice(2)}`, chart))
      .then(({ svg }) => {
        if (cancel || !ref.current) return;
        ref.current.innerHTML = svg;
        onSvg?.(svg);
      })
      .catch((e) => !cancel && setError(e.message || 'Could not render diagram'))
      .finally(() => !cancel && setLoading(false));
    return () => {
      cancel = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chart]);
  return (
    <div className="relative">
      {loading && <Spinner label="Rendering diagram…" className="p-4" />}
      {error && <div className="text-bad text-sm p-4">Diagram error: {error}</div>}
      <div ref={ref} className="overflow-auto [&_svg]:mx-auto [&_svg]:max-w-full" />
    </div>
  );
}
