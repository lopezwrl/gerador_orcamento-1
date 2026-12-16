import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { animate, AnimatePresence, motion } from 'framer-motion';
import { Store, X } from 'lucide-react';
import { storeLogoUrl } from '../lib/format';

export const OT_EASE: [number, number, number, number] = [0.16, 1, 0.3, 1];
export const OT_SPRING = { type: 'spring' as const, stiffness: 380, damping: 28, mass: 0.85 };

export function PageMotion({ children }: { children: React.ReactNode }) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 14 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -8 }}
      transition={{ duration: 0.3, ease: OT_EASE }}
    >
      {children}
    </motion.div>
  );
}

export function AnimatedNumber({
  value,
  currency = false,
  suffix = '',
}: {
  value: number;
  currency?: boolean;
  suffix?: string;
}) {
  const [display, setDisplay] = useState(value);
  const currentRef = useRef(0);

  useEffect(() => {
    const controls = animate(currentRef.current, value, {
      duration: 0.65,
      ease: OT_EASE,
      onUpdate: (latest) => {
        currentRef.current = latest;
        setDisplay(latest);
      },
      onComplete: () => {
        currentRef.current = value;
        setDisplay(value);
      },
    });
    return () => controls.stop();
  }, [value]);

  if (currency) {
    return (
      <>
        {display.toLocaleString('pt-BR', {
          style: 'currency',
          currency: 'BRL',
          minimumFractionDigits: 2,
          maximumFractionDigits: 2,
        })}
        {suffix}
      </>
    );
  }
  return (
    <>
      {Math.round(display)}
      {suffix}
    </>
  );
}

export function Skeleton({ className = '' }: { className?: string }) {
  return <div aria-hidden="true" className={`ot-skeleton rounded-xl ${className}`} />;
}

export function CardGridSkeleton({ cards = 6, cols = 'lg:grid-cols-3' }: { cards?: number; cols?: string }) {
  return (
    <div aria-busy="true" aria-label="Carregando conteúdo" className={`grid grid-cols-1 gap-4 sm:grid-cols-2 ${cols}`}>
      {Array.from({ length: cards }).map((_, i) => (
        <div key={i} className="ot-card flex flex-col gap-3 p-5">
          <div className="flex items-center justify-between gap-3">
            <Skeleton className="h-5 w-24 rounded-full" />
            <Skeleton className="h-5 w-14 rounded-full" />
          </div>
          <Skeleton className="h-4 w-4/5" />
          <Skeleton className="h-4 w-3/5" />
          <div className="mt-2 flex items-center justify-between border-t border-[var(--border)] pt-3">
            <Skeleton className="h-6 w-24" />
            <Skeleton className="h-8 w-20 rounded-lg" />
          </div>
        </div>
      ))}
    </div>
  );
}

export function ListSkeleton({ rows = 3 }: { rows?: number }) {
  return (
    <div aria-busy="true" aria-label="Carregando lista" className="flex flex-col gap-3.5">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="ot-card flex flex-wrap items-center gap-4 p-5">
          <Skeleton className="h-20 w-20 shrink-0 rounded-xl" />
          <div className="min-w-[200px] flex-1 space-y-2.5">
            <Skeleton className="h-4 w-3/4" />
            <Skeleton className="h-3.5 w-1/3" />
          </div>
          <Skeleton className="h-9 w-28 rounded-xl" />
        </div>
      ))}
    </div>
  );
}

export function ResultsSkeleton() {
  return (
    <div aria-busy="true" aria-label="Carregando resultados" className="space-y-6">
      <Skeleton className="h-16 w-full rounded-2xl" />
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="ot-card flex flex-col gap-2.5 p-5">
            <div className="flex items-center gap-2.5">
              <Skeleton className="h-9 w-9 rounded-xl" />
              <Skeleton className="h-3 w-24" />
            </div>
            <Skeleton className="h-7 w-32" />
          </div>
        ))}
      </div>
      <div className="ot-card p-5 space-y-3">
        <Skeleton className="h-4 w-32" />
        <Skeleton className="h-24 w-full rounded-2xl" />
      </div>
      <CardGridSkeleton cards={6} />
    </div>
  );
}

export function StatCard({
  icon,
  label,
  value,
  currency = false,
  textValue,
  desc,
  delta,
  tone = 'royal',
  delay = 0,
}: {
  icon: React.ReactNode;
  label: string;
  value?: number;
  currency?: boolean;
  textValue?: string;
  desc?: string;
  delta?: string;
  tone?: 'royal' | 'teal' | 'amber' | 'gold' | 'purple' | 'danger';
  delay?: number;
}) {
  const toneStyles = {
    royal: {
      bar: 'bg-[var(--royal)]',
      ico: 'bg-[var(--ice)] text-[var(--royal)]',
      val: 'text-[var(--text)]',
    },
    teal: {
      bar: 'bg-[var(--teal)]',
      ico: 'bg-[var(--teal-lt)] text-[var(--teal)]',
      val: 'text-[var(--teal)]',
    },
    amber: {
      bar: 'bg-[var(--amber)]',
      ico: 'bg-[var(--amber-lt)] text-[var(--amber)]',
      val: 'text-[var(--amber)]',
    },
    gold: {
      bar: 'bg-[var(--gold)]',
      ico: 'bg-[var(--gold-lt)] text-[var(--gold)]',
      val: 'text-[var(--gold)]',
    },
    purple: {
      bar: 'bg-[var(--purple)]',
      ico: 'bg-[var(--purple-lt)] text-[var(--purple)]',
      val: 'text-[var(--purple)]',
    },
    danger: {
      bar: 'bg-[var(--danger)]',
      ico: 'bg-[var(--danger-lt)] text-[var(--danger)]',
      val: 'text-[var(--danger)]',
    },
  }[tone];

  return (
    <motion.div
      initial={{ opacity: 0, y: 18, scale: 0.97 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={{ duration: 0.44, delay, ease: OT_EASE }}
      whileHover={{ y: -3, transition: { duration: 0.2, ease: OT_EASE } }}
      className="group relative min-w-0 overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 sm:p-5 shadow-[var(--shadow-sm)] transition-shadow hover:border-[var(--border2)] hover:shadow-[var(--shadow)]"
    >
      <span
        className={`absolute inset-x-0 top-0 h-[3px] origin-left scale-x-0 transition-transform duration-300 ease-out group-hover:scale-x-100 ${toneStyles.bar}`}
      />
      <div className="flex min-w-0 flex-col gap-2">
        <div className="flex items-center gap-2.5">
          <div
            className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl transition-transform duration-300 group-hover:-rotate-6 group-hover:scale-110 ${toneStyles.ico}`}
          >
            {icon}
          </div>
          <div className="min-w-0 truncate text-[11px] font-bold uppercase tracking-wider text-[var(--muted)]">
            {label}
          </div>
        </div>
        <div
          className={`min-w-0 font-mono-num text-[clamp(1.15rem,1.65vw,1.45rem)] font-bold leading-tight tracking-tight whitespace-nowrap ${toneStyles.val}`}
        >
          {textValue !== undefined ? textValue : <AnimatedNumber value={value || 0} currency={currency} />}
        </div>
        {(delta || desc) && (
          <div className={`min-w-0 truncate text-xs font-semibold ${delta ? 'text-[var(--teal)]' : 'text-[var(--muted)]'}`}>
            {delta || desc}
          </div>
        )}
      </div>
    </motion.div>
  );
}

export function PageHeader({
  icon,
  title,
  subtitle,
  actions,
}: {
  icon: React.ReactNode;
  title: string;
  subtitle?: React.ReactNode;
  actions?: React.ReactNode;
}) {
  return (
    <motion.div
      initial={{ opacity: 0, y: -12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.38, ease: OT_EASE }}
      className="mb-7 flex flex-wrap items-center justify-between gap-4"
    >
      <div className="flex items-center gap-3.5">
        <motion.div
          initial={{ scale: 0.85, rotate: -6 }}
          animate={{ scale: 1, rotate: 0 }}
          transition={OT_SPRING}
          className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-[var(--ice)] text-[var(--royal)] shadow-[var(--shadow-sm)]"
        >
          {icon}
        </motion.div>
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-[var(--text)]">{title}</h1>
          {subtitle && <div className="mt-0.5 text-[13px] text-[var(--muted2)]">{subtitle}</div>}
        </div>
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2.5">{actions}</div>}
    </motion.div>
  );
}

export function StoreLogo({
  name,
  logoSlug,
  size = 'md',
}: {
  name: string;
  logoSlug?: string;
  size?: 'sm' | 'md';
}) {
  const [failed, setFailed] = useState(false);
  const src = logoSlug
    ? `/static/logos/${logoSlug}.${
        logoSlug === 'fastshop' || logoSlug === 'gigantec' || logoSlug === 'makerhero' || logoSlug === 'kalunga'
          ? 'svg'
          : 'png'
      }`
    : storeLogoUrl(name);

  return (
    <span
      className={`grid shrink-0 place-items-center overflow-hidden border border-[var(--border)] bg-white ${
        size === 'sm' ? 'h-6 w-16 rounded-md px-1.5 py-0.5' : 'h-10 w-24 rounded-xl px-2 py-1'
      }`}
    >
      {src && !failed ? (
        <img
          src={src}
          alt={name}
          loading="lazy"
          onError={() => setFailed(true)}
          className="max-h-full max-w-full object-contain"
        />
      ) : (
        <Store className={size === 'sm' ? 'h-3.5 w-3.5 text-[var(--muted)]' : 'h-4 w-4 text-[var(--muted)]'} />
      )}
    </span>
  );
}

export function Modal({
  open,
  onClose,
  title,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: React.ReactNode;
}) {
  const titleId = React.useId();
  const prevFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!open) return;
    prevFocusRef.current = document.activeElement as HTMLElement | null;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      prevFocusRef.current?.focus?.();
    };
  }, [open, onClose]);

  if (typeof document === 'undefined') return null;

  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2 }}
          onClick={onClose}
          className="fixed inset-0 z-[120] grid place-items-center bg-slate-950/60 p-4 backdrop-blur-sm"
        >
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-labelledby={titleId}
            initial={{ opacity: 0, scale: 0.94, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.95, y: 8 }}
            transition={OT_SPRING}
            onClick={(e) => e.stopPropagation()}
            className="max-h-[90vh] w-full max-w-xl origin-center overflow-y-auto rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-6 text-[var(--text)] shadow-[var(--shadow-lg)]"
          >
            <div className="mb-4 flex items-center justify-between gap-4">
              <h2 id={titleId} className="text-lg font-extrabold tracking-tight">{title}</h2>
              <button
                type="button"
                onClick={onClose}
                className="grid h-9 w-9 cursor-pointer place-items-center rounded-lg border border-[var(--border)] bg-[var(--surface2)] text-[var(--muted)] transition hover:border-[var(--royal)] hover:text-[var(--royal)]"
                aria-label="Fechar"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            {children}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body
  );
}
