// Shared building blocks for every screen.
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode, type ButtonHTMLAttributes, type InputHTMLAttributes } from 'react';
import { createPortal } from 'react-dom';
import { getToast, subscribeToast } from '../lib/toast';
import { useEscape } from '../lib/hooks';

export const cx = (...c: (string | false | null | undefined)[]): string => c.filter(Boolean).join(' ');

export function Icon({ name, fill, size, className, style }: { name: string; fill?: boolean; size?: number; className?: string; style?: React.CSSProperties }) {
  return <span className={cx('ic', fill && 'fill', className)} style={{ ...(size ? { fontSize: size } : {}), ...style }} aria-hidden="true">{name}</span>;
}

/** A menu photo that fills its box, whatever its shape. The whole picture stays visible, and a blurred, enlarged copy of
 *  the same photo fills the empty sides, so a tall bottle or a wide dish never sits between grey bars. Style in base.css. */
export function FitPhoto({ src, className, lazy }: { src: string; className?: string; lazy?: boolean }) {
  const load = lazy ? 'lazy' : undefined;
  return (
    <span className={cx('ph-fit', className)}>
      <img className="ph-fit-bg" src={src} alt="" aria-hidden="true" loading={load} decoding="async" />
      <img className="ph-fit-img" src={src} alt="" loading={load} decoding="async" />
    </span>
  );
}

type BtnProps = ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'soft' | 'outline' | 'ghost' | 'danger' | 'danger-outline' | 'danger-ghost' | 'ok' | 'bill'; size?: 'sm' | 'md' | 'lg' | 'xl'; icon?: string; block?: boolean };
export function Btn({ variant = 'soft', size, icon, block, className, children, type = 'button', ...rest }: BtnProps) {
  return (
    <button type={type} className={cx('btn', variant, size, block && 'block', className)} {...rest}>
      {icon && <Icon name={icon} />}{children}
    </button>
  );
}

export function Chip({ on, children, onClick, sub, size, className, disabled }: { on?: boolean; children: ReactNode; onClick?: () => void; sub?: ReactNode; size?: 'sm'; className?: string; disabled?: boolean }) {
  return (
    <button type="button" className={cx('chip', on && 'on', size, className)} onClick={onClick} aria-pressed={!!on} disabled={disabled}>
      {children}{sub != null && sub !== '' && <span className="sub">{sub}</span>}
    </button>
  );
}

export function Seg<T extends string>({ value, options, onChange, block }: { value: T; options: [T, ReactNode][]; onChange: (v: T) => void; block?: boolean }) {
  return (
    <div className={cx('seg', block && 'block')} role="tablist">
      {options.map(([v, label]) => (
        <button key={v} type="button" role="tab" aria-selected={v === value} className={cx(v === value && 'on')} onClick={() => onChange(v)}>{label}</button>
      ))}
    </div>
  );
}

export function Field({ label, hint, children, className }: { label: ReactNode; hint?: ReactNode; children: ReactNode; className?: string }) {
  return <label className={cx('field', className)}>{label}{children}{hint && <span className="hint">{hint}</span>}</label>;
}

export function TextInput({ className, size, ...rest }: Omit<InputHTMLAttributes<HTMLInputElement>, 'size'> & { size?: 'sm' }) {
  return <input className={cx('input', size, className)} {...rest} />;
}

export function PasswordInput({ value, onChange, placeholder, autoComplete, inputRef, onKeyDown, id }: { value: string; onChange: (v: string) => void; placeholder?: string; autoComplete?: string; inputRef?: React.Ref<HTMLInputElement>; onKeyDown?: (e: React.KeyboardEvent) => void; id?: string }) {
  const [show, setShow] = useState(false);
  return (
    <div className="input-wrap">
      <input id={id} ref={inputRef} className="input" type={show ? 'text' : 'password'} value={value} onChange={e => onChange(e.target.value)} placeholder={placeholder} autoComplete={autoComplete} onKeyDown={onKeyDown} autoCapitalize="none" spellCheck={false} />
      <button type="button" className="icon-btn" onClick={() => setShow(!show)} aria-label={show ? 'Masquer le mot de passe' : 'Afficher le mot de passe'}><Icon name={show ? 'visibility_off' : 'visibility'} /></button>
    </div>
  );
}

export function Stepper({ value, onMinus, onPlus, min = 1, label }: { value: number | string; onMinus: () => void; onPlus: () => void; min?: number; label?: string }) {
  return (
    <div className="stepper" role="group" aria-label={label}>
      <button type="button" onClick={onMinus} disabled={Number(value) <= min} aria-label="remove"><Icon name="remove" /></button>
      <span>{value}</span>
      <button type="button" onClick={onPlus} aria-label="add"><Icon name="add" /></button>
    </div>
  );
}

export function ErrorLine({ children }: { children: ReactNode }) {
  if (!children) return null;
  return <div className="error" role="alert"><Icon name="error" />{children}</div>;
}

export function Avatar({ ini, size, className }: { ini: string; size?: 'sm' | 'lg'; className?: string }) {
  return <span className={cx('avatar', size, className)}>{ini}</span>;
}

/** An empty state: an icon in a soft disc, an optional title, a line of text and an optional action. */
export function Empty({ icon, title, children, action, small, className }: { icon?: string; title?: ReactNode; children?: ReactNode; action?: ReactNode; small?: boolean; className?: string }) {
  return (
    <div className={cx('empty', small && 'sm', className)}>
      {icon && <Icon name={icon} />}
      {title && <div className="empty-title">{title}</div>}
      {children && <div className="empty-text">{children}</div>}
      {action && <div className="empty-act">{action}</div>}
    </div>
  );
}

/** A dialog: centred on wide screens, a bottom sheet on phones. Escape or a tap outside closes it. */
export function Sheet({ title, sub, onClose, children, foot, width, headExtra, className }: { title: ReactNode; sub?: ReactNode; onClose: () => void; children?: ReactNode; foot?: ReactNode; width?: 'wide' | 'xwide' | 'narrow'; headExtra?: ReactNode; className?: string }) {
  useEscape(onClose);
  const down = useRef(false);
  useEffect(() => { const prev = document.body.style.overflow; document.body.style.overflow = 'hidden'; return () => { document.body.style.overflow = prev; }; }, []);
  return createPortal(
    <div className="sheet-back" onMouseDown={e => { down.current = e.target === e.currentTarget; }} onClick={e => { if (e.target === e.currentTarget && down.current) onClose(); }}>
      <div className={cx('sheet', width, className)} role="dialog" aria-modal="true">
        <div className="sheet-head">
          <div className="grow"><h2>{title}</h2>{sub && <div className="sub">{sub}</div>}</div>
          {headExtra}
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Fermer"><Icon name="close" /></button>
        </div>
        {children && <div className="sheet-body">{children}</div>}
        {foot && <div className="sheet-foot">{foot}</div>}
      </div>
    </div>,
    document.body,
  );
}

export function Toaster() {
  const t = useSyncExternalStore(subscribeToast, getToast);
  const [last, setLast] = useState(t);
  useEffect(() => { if (t) setLast(t); }, [t]);
  const shown = t || last;
  return (
    <div id="av-toast" className={cx(t && 'on', shown?.err && 'err')} role="status" aria-live="polite">
      {shown && <Icon name={shown.err ? 'error' : 'check_circle'} />}{shown?.msg}
    </div>
  );
}

export function OfflineBanner({ online }: { online: boolean }) {
  return <div id="av-offline" className={cx(!online && 'on')} role="alert"><Icon name="wifi_off" size={20} />Hors ligne · les commandes partent dès le retour du réseau</div>;
}

export function Clock({ now, className }: { now: number; className?: string }) {
  const d = new Date(now);
  return <span className={cx('tnum', className)}>{String(d.getHours()).padStart(2, '0')}:{String(d.getMinutes()).padStart(2, '0')}</span>;
}
