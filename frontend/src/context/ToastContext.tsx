import React, { createContext, useCallback, useContext, useState } from 'react';

type ToastType = 'success' | 'error' | 'info';

interface Toast {
  id: number;
  msg: string;
  type: ToastType;
}

interface ToastCtx {
  notify: (msg: string, type?: ToastType) => void;
}

const Ctx = createContext<ToastCtx>({ notify: () => {} });

let _id = 0;

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);

  const notify = useCallback((msg: string, type: ToastType = 'info') => {
    const id = ++_id;
    setToasts((p) => [...p, { id, msg, type }]);
    setTimeout(() => setToasts((p) => p.filter((t) => t.id !== id)), 3800);
  }, []);

  return (
    <Ctx.Provider value={{ notify }}>
      {children}
      <div id="notif" style={{ position: 'fixed', top: 20, right: 20, zIndex: 9999, display: 'flex', flexDirection: 'column', gap: 8 }}>
        {toasts.map((t) => (
          <div key={t.id} className={`notif-item notif-${t.type}`}>
            <span style={{ fontWeight: 600, color: t.type === 'success' ? 'var(--primary)' : t.type === 'error' ? 'var(--danger)' : 'var(--accent)' }}>
              {t.type === 'success' ? '✓' : t.type === 'error' ? '✕' : 'ℹ'}
            </span>
            <span className="notif-msg">{t.msg}</span>
          </div>
        ))}
      </div>
    </Ctx.Provider>
  );
}

export const useToast = () => useContext(Ctx);
