import { useEffect } from 'react';
import { Loader2, X, CheckCircle2, CircleDashed, AlertTriangle, CircleOff, ShieldCheck, ShieldAlert, ShieldQuestion } from 'lucide-react';

const cx = (...c) => c.filter(Boolean).join(' ');
export { cx };

export function Button({ variant = 'default', size = 'md', className, children, loading, icon: Icon, ...props }) {
  const base = 'inline-flex items-center justify-center gap-1.5 rounded-lg font-medium whitespace-nowrap transition disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40';
  const sizes = { sm: 'px-2.5 py-1 text-[13px]', md: 'px-3.5 py-2 text-sm', lg: 'px-5 py-2.5 text-sm' };
  const variants = {
    default: 'bg-panel-2 border border-line-2 text-fg hover:bg-panel-3 hover:border-[#3d4659]',
    primary: 'bg-accent border border-accent text-white hover:bg-accent-3 hover:border-accent-3',
    ghost: 'bg-transparent border border-transparent text-fg-2 hover:bg-panel-2 hover:text-fg',
    danger: 'bg-panel-2 border border-line-2 text-fg hover:text-bad hover:border-bad hover:bg-bad/10',
  };
  return (
    <button className={cx(base, sizes[size], variants[variant], className)} disabled={loading || props.disabled} {...props}>
      {loading ? <Loader2 size={15} className="animate-spin" /> : Icon ? <Icon size={15} /> : null}
      {children}
    </button>
  );
}

export function IconButton({ icon: Icon, label, className, ...props }) {
  return (
    <button aria-label={label} title={label} className={cx('inline-grid place-items-center w-8 h-8 rounded-lg text-fg-2 hover:bg-panel-2 hover:text-fg transition', className)} {...props}>
      <Icon size={16} />
    </button>
  );
}

export function Card({ className, children, ...p }) {
  return (
    <div className={cx('card', className)} {...p}>
      {children}
    </div>
  );
}

export function CardHeader({ title, subtitle, actions, icon: Icon }) {
  return (
    <div className="flex items-start justify-between gap-3 px-5 pt-4 pb-3">
      <div className="flex items-start gap-2.5 min-w-0">
        {Icon && (
          <div className="w-8 h-8 shrink-0 rounded-lg bg-accent/15 text-accent-2 grid place-items-center">
            <Icon size={16} />
          </div>
        )}
        <div className="min-w-0">
          <h3 className="font-semibold text-[15px] leading-tight">{title}</h3>
          {subtitle && <p className="text-xs text-fg-3 mt-0.5">{subtitle}</p>}
        </div>
      </div>
      {actions && <div className="flex items-center gap-2 shrink-0">{actions}</div>}
    </div>
  );
}

export function Spinner({ label, className }) {
  return (
    <span className={cx('inline-flex items-center gap-2 text-fg-2 text-sm', className)}>
      <Loader2 size={16} className="animate-spin" />
      {label}
    </span>
  );
}

export function Skeleton({ className }) {
  return <div className={cx('animate-pulse rounded-lg bg-panel-2', className)} />;
}

export function Stat({ label, value, sub, tone, icon: Icon }) {
  const tones = { ok: 'text-ok', warn: 'text-warn', bad: 'text-bad', accent: 'text-accent-2' };
  return (
    <div className="card px-4 py-3.5">
      <div className="flex items-center justify-between">
        <span className="text-xs font-medium text-fg-2">{label}</span>
        {Icon && <Icon size={15} className="text-fg-3" />}
      </div>
      <div className={cx('text-2xl font-bold tracking-tight mt-1', tones[tone])}>{value}</div>
      {sub && <div className="text-[11.5px] text-fg-3 mt-0.5">{sub}</div>}
    </div>
  );
}

export function Empty({ icon: Icon, title, children, action, className }) {
  return (
    <div className={cx('flex flex-col items-center text-center max-w-md mx-auto py-14 px-4 text-fg-2', className)}>
      {Icon && (
        <div className="w-12 h-12 rounded-2xl bg-accent/15 text-accent-2 grid place-items-center mb-3">
          <Icon size={22} />
        </div>
      )}
      <h3 className="text-base font-semibold text-fg">{title}</h3>
      {children && <p className="mt-1 text-sm">{children}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function Badge({ tone = 'neutral', children, className, title }) {
  const tones = {
    neutral: 'bg-panel-2 text-fg-2 border-line-2',
    accent: 'bg-accent/15 text-accent-2 border-accent/30',
    ok: 'bg-ok/10 text-ok border-ok/30',
    warn: 'bg-warn/10 text-warn border-warn/30',
    bad: 'bg-bad/10 text-bad border-bad/30',
  };
  return (
    <span title={title} className={cx('inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[11px] font-semibold whitespace-nowrap', tones[tone], className)}>
      {children}
    </span>
  );
}

export function StatusBadge({ status }) {
  if (status === 'ready') return <Badge tone="ok"><CheckCircle2 size={11} /> Ready</Badge>;
  if (status === 'indexing' || status === 'queued') return <Badge tone="accent"><Loader2 size={11} className="animate-spin" /> Indexing</Badge>;
  if (status === 'error') return <Badge tone="bad"><AlertTriangle size={11} /> Failed</Badge>;
  return <Badge>{status}</Badge>;
}

export const TRUST = {
  high: { label: 'High confidence', tone: 'ok', icon: ShieldCheck, hint: 'Most statements are backed by cited code or verified identifiers.' },
  medium: { label: 'Partly verified', tone: 'warn', icon: ShieldQuestion, hint: 'Some statements could not be fully verified against the code.' },
  low: { label: 'Low confidence', tone: 'bad', icon: ShieldAlert, hint: 'Many statements lack evidence or mention things not in the code.' },
  abstained: { label: 'Not found in code', tone: 'neutral', icon: CircleOff, hint: 'The answer says the subject is not in the indexed code instead of guessing.' },
};

export function TrustBadge({ level, coverage, size }) {
  const t = TRUST[level] || TRUST.low;
  const Icon = t.icon;
  return (
    <Badge tone={t.tone} title={t.hint} className={size === 'lg' ? 'text-xs px-2.5 py-1' : ''}>
      <Icon size={size === 'lg' ? 13 : 11} />
      {t.label}
      {coverage !== undefined && level !== 'abstained' && <span className="opacity-80 font-medium">· {Math.round(coverage * 100)}% evidence</span>}
    </Badge>
  );
}

export const SENTENCE_STATUS = {
  supported: { label: 'Supported', tone: 'ok', icon: CheckCircle2 },
  partial: { label: 'Partly supported', tone: 'warn', icon: CircleDashed },
  unsupported: { label: 'Unsupported', tone: 'bad', icon: AlertTriangle },
  'no-evidence': { label: 'No code evidence', tone: 'neutral', icon: CircleDashed },
  abstained: { label: 'Declined (not found)', tone: 'neutral', icon: CircleOff },
};

export function Modal({ open, onClose, title, children, footer, width = 'max-w-lg' }) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e) => e.key === 'Escape' && onClose?.();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 grid place-items-center p-4 bg-black/60 animate-fade" onMouseDown={(e) => e.target === e.currentTarget && onClose?.()}>
      <div className={cx('card w-full shadow-2xl animate-rise', width)} role="dialog" aria-modal="true" aria-label={title}>
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-line">
          <h3 className="font-semibold">{title}</h3>
          <IconButton icon={X} label="Close" onClick={onClose} />
        </div>
        <div className="p-5">{children}</div>
        {footer && <div className="px-5 py-3.5 border-t border-line flex justify-end gap-2">{footer}</div>}
      </div>
    </div>
  );
}

export function Tabs({ tabs, value, onChange, className }) {
  return (
    <div className={cx('flex gap-1 border-b border-line overflow-x-auto', className)} role="tablist">
      {tabs.map((t) => (
        <button
          key={t.id}
          role="tab"
          aria-selected={value === t.id}
          onClick={() => onChange(t.id)}
          className={cx('px-3 py-2 text-sm font-medium border-b-2 -mb-px whitespace-nowrap transition flex items-center gap-1.5', value === t.id ? 'border-accent text-fg' : 'border-transparent text-fg-3 hover:text-fg-2')}
        >
          {t.icon && <t.icon size={14} />}
          {t.label}
          {t.count !== undefined && <span className="text-[11px] px-1.5 rounded-full bg-panel-2 text-fg-3">{t.count}</span>}
        </button>
      ))}
    </div>
  );
}

export function Segmented({ options, value, onChange }) {
  return (
    <div className="inline-flex bg-panel border border-line rounded-lg p-0.5">
      {options.map((o) => (
        <button key={o.value} onClick={() => onChange(o.value)} className={cx('px-3 py-1 rounded-md text-[13px] transition whitespace-nowrap', value === o.value ? 'bg-accent/20 text-white' : 'text-fg-2 hover:text-fg')}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Progress({ value, tone = 'accent' }) {
  const tones = { accent: 'bg-accent', ok: 'bg-ok', bad: 'bg-bad' };
  return (
    <div className="h-1.5 w-full rounded-full bg-ink-2 overflow-hidden">
      <div className={cx('h-full rounded-full transition-all duration-500', tones[tone])} style={{ width: `${Math.max(2, Math.min(100, value))}%` }} />
    </div>
  );
}

export function PageHeader({ title, subtitle, actions }) {
  return (
    <div className="flex flex-col md:flex-row md:items-end md:justify-between gap-3 mb-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">{title}</h1>
        {subtitle && <p className="text-fg-3 mt-1 max-w-3xl">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function Toaster({ toasts }) {
  return (
    <div className="fixed bottom-5 right-5 z-[60] flex flex-col gap-2 w-[min(380px,calc(100vw-40px))]" role="status" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className={cx('card px-4 py-3 text-[13px] shadow-2xl animate-rise border-l-4', t.kind === 'success' ? 'border-l-ok' : t.kind === 'error' ? 'border-l-bad' : 'border-l-accent')}>
          {t.message}
        </div>
      ))}
    </div>
  );
}

export function Select({ value, onChange, options, className, ...p }) {
  return (
    <select value={value} onChange={(e) => onChange(e.target.value)} className={cx('input py-1.5 pr-8 w-auto', className)} {...p}>
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  );
}

// Brand icons were removed from lucide-react, so GitHub's mark is drawn here.
export function Github({ size = 16, className }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
      <path d="M12 .5a11.5 11.5 0 0 0-3.64 22.41c.58.1.79-.25.79-.56v-2c-3.2.7-3.88-1.37-3.88-1.37-.53-1.33-1.28-1.69-1.28-1.69-1.05-.71.08-.7.08-.7 1.16.08 1.77 1.19 1.77 1.19 1.03 1.77 2.71 1.26 3.37.96.1-.75.4-1.26.73-1.55-2.55-.29-5.24-1.28-5.24-5.69 0-1.26.45-2.29 1.19-3.1-.12-.29-.52-1.46.11-3.05 0 0 .97-.31 3.17 1.18a11 11 0 0 1 5.77 0c2.2-1.49 3.17-1.18 3.17-1.18.63 1.59.23 2.76.11 3.05.74.81 1.19 1.84 1.19 3.1 0 4.42-2.7 5.39-5.26 5.68.41.36.78 1.06.78 2.14v3.17c0 .31.21.67.8.56A11.5 11.5 0 0 0 12 .5Z" />
    </svg>
  );
}
