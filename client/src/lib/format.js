export const pct = (v) => (v === null || v === undefined || Number.isNaN(v) ? '—' : `${Math.round(v * 100)}%`);
export const num = (v) => (v === null || v === undefined ? '—' : Number(v).toLocaleString());
export const ms = (v) => (v === null || v === undefined ? '—' : v >= 1000 ? `${(v / 1000).toFixed(1)} s` : `${Math.round(v)} ms`);

export function timeAgo(iso) {
  if (!iso) return '';
  const s = Math.round((Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 45) return 'just now';
  if (s < 3600) return `${Math.max(1, Math.floor(s / 60))} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  if (s < 86400 * 7) return `${Math.floor(s / 86400)} d ago`;
  return new Date(iso).toLocaleDateString();
}

export const LANG_COLORS = {
  JavaScript: '#f1e05a', TypeScript: '#3178c6', Python: '#3572A5', Java: '#b07219', Go: '#00ADD8', Rust: '#dea584', 'C#': '#178600', PHP: '#4F5D95',
  Ruby: '#701516', Kotlin: '#A97BFF', C: '#555555', 'C++': '#f34b7d', Swift: '#F05138', Scala: '#c22d40', Dart: '#00B4AB', HTML: '#e34c26', CSS: '#563d7c',
  SCSS: '#c6538c', JSON: '#8b93a7', YAML: '#cb171e', Markdown: '#6e7781', Shell: '#89e051', SQL: '#e38c00', Vue: '#41b883', Svelte: '#ff3e00', TOML: '#9c4221', XML: '#0060ac', Gradle: '#02303A',
};
export const langColor = (l) => LANG_COLORS[l] || '#7c5cff';

export const HLJS_LANG = {
  JavaScript: 'javascript', TypeScript: 'typescript', Python: 'python', Java: 'java', Go: 'go', Rust: 'rust', 'C#': 'csharp', PHP: 'php', Ruby: 'ruby', Kotlin: 'kotlin',
  C: 'c', 'C++': 'cpp', Swift: 'swift', Scala: 'scala', Dart: 'dart', HTML: 'xml', XML: 'xml', CSS: 'css', SCSS: 'scss', JSON: 'json', YAML: 'yaml', Markdown: 'markdown', Shell: 'bash', SQL: 'sql', TOML: 'ini', Vue: 'xml', Svelte: 'xml',
};
