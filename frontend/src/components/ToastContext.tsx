import React, { createContext, useCallback, useContext, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { AlertCircle, Check } from 'lucide-react';
import { Link } from 'react-router-dom';
import { OT_SPRING } from './MotionPrimitives';

type ToastItem = {
  id: number;
  title: string;
  detail?: string;
  type: 'sucesso' | 'erro';
  linkTo?: string;
  linkLabel?: string;
};

type ToastContextValue = {
  pushToast: (item: Omit<ToastItem, 'id'>) => void;
};

const ToastContext = createContext<ToastContextValue>({ pushToast: () => {} });

export function useToast() {
  return useContext(ToastContext);
}

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const remove = useCallback((id: number) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const pushToast = useCallback((item: Omit<ToastItem, 'id'>) => {
    const id = Date.now() + Math.random();
    setToasts((prev) => [...prev.slice(-2), { ...item, id }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3600);
  }, []);

  return (
    <ToastContext.Provider value={{ pushToast }}>
      {children}
      <div className="pointer-events-none fixed right-5 bottom-20 z-[100] flex w-[min(360px,calc(100vw-32px))] flex-col gap-2.5 md:bottom-5">
        <AnimatePresence mode="popLayout">
          {toasts.map((t) => (
            <motion.div
              key={t.id}
              layout
              drag="x"
              dragConstraints={{ left: 0, right: 260 }}
              dragElastic={0.25}
              onDragEnd={(_, info) => {
                if (info.offset.x > 75 || info.velocity.x > 380) {
                  remove(t.id);
                }
              }}
              initial={{ opacity: 0, y: 20, scale: 0.94 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, x: 48, scale: 0.95 }}
              whileDrag={{ scale: 0.98 }}
              transition={OT_SPRING}
              onClick={() => remove(t.id)}
              className={`pointer-events-auto relative flex cursor-grab active:cursor-grabbing items-center gap-3 overflow-hidden rounded-2xl border border-[var(--border)] border-l-4 bg-[var(--surface)] px-3.5 py-3 shadow-[var(--shadow-lg)] ${
                t.type === 'erro' ? 'border-l-[var(--danger)]' : 'border-l-[var(--teal)]'
              }`}
            >
              <span
                className={`grid h-7 w-7 shrink-0 place-items-center rounded-full ${
                  t.type === 'erro'
                    ? 'bg-[var(--danger-lt)] text-[var(--danger)]'
                    : 'bg-[var(--teal-lt)] text-[var(--teal)]'
                }`}
              >
                {t.type === 'erro' ? <AlertCircle className="h-4 w-4" /> : <Check className="h-4 w-4 stroke-[2.6]" />}
              </span>
              <div className="min-w-0 flex-1">
                <strong className="block truncate text-[12.5px] font-bold text-[var(--text)]">{t.title}</strong>
                {t.detail && (
                  <span className="block truncate text-xs text-[var(--muted)]">{t.detail}</span>
                )}
              </div>
              {t.linkTo && (
                <Link
                  to={t.linkTo}
                  onClick={(e) => e.stopPropagation()}
                  className="shrink-0 text-xs font-bold text-[var(--royal)] hover:underline"
                >
                  {t.linkLabel || 'Abrir'}
                </Link>
              )}
              <motion.i
                initial={{ scaleX: 1 }}
                animate={{ scaleX: 0 }}
                transition={{ duration: 3.5, ease: 'linear' }}
                className={`absolute inset-x-0 bottom-0 h-[3px] origin-left ${
                  t.type === 'erro' ? 'bg-[var(--danger)]' : 'bg-[var(--teal)]'
                }`}
              />
            </motion.div>
          ))}
        </AnimatePresence>
      </div>
    </ToastContext.Provider>
  );
}
