import React, { createContext, useCallback, useContext, useRef, useState } from 'react';

export type ToastType = 'success' | 'error' | 'warning' | 'info';

export interface ToastItem {
  id: string;
  message: string;
  type: ToastType;
  duration: number;
}

interface ToastContextValue {
  toasts: ToastItem[];
  showToast: (message: string, type?: ToastType, duration?: number) => void;
  dismissToast: (id: string) => void;
}

const ToastContext = createContext<ToastContextValue | undefined>(undefined);

const DEFAULT_TOAST_DURATION_MS = 4000;

export const ToastProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const timersRef = useRef<Map<string, number>>(new Map());
  const recentKeysRef = useRef<Map<string, { id: string; at: number }>>(new Map());

  const dismissToast = useCallback((id: string) => {
    const existingTimer = timersRef.current.get(id);
    if (existingTimer !== undefined) {
      window.clearTimeout(existingTimer);
      timersRef.current.delete(id);
    }
    for (const [k, v] of recentKeysRef.current.entries()) {
      if (v.id === id) recentKeysRef.current.delete(k);
    }
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const showToast = useCallback(
    (message: string, type: ToastType = 'info', duration: number = DEFAULT_TOAST_DURATION_MS) => {
      const cleanMsg = (message || '').trim();
      if (!cleanMsg) return;
      const dedupeKey = `${type}:${cleanMsg}`;
      const now = Date.now();
      const existing = recentKeysRef.current.get(dedupeKey);

      // Deduplicate identical toasts fired within 1.5s or already visible on screen
      if (existing && now - existing.at < 1500) {
        const oldTimer = timersRef.current.get(existing.id);
        if (oldTimer !== undefined) window.clearTimeout(oldTimer);
        const refreshedTimer = window.setTimeout(() => dismissToast(existing.id), duration);
        timersRef.current.set(existing.id, refreshedTimer);
        recentKeysRef.current.set(dedupeKey, { id: existing.id, at: now });
        return;
      }

      const id = `toast_${now}_${Math.random().toString(36).slice(2, 8)}`;
      recentKeysRef.current.set(dedupeKey, { id, at: now });
      setToasts((prev) => {
        const filtered = prev.filter((item) => `${item.type}:${item.message.trim()}` !== dedupeKey);
        return [...filtered.slice(-3), { id, message: cleanMsg, type, duration }];
      });

      const timer = window.setTimeout(() => {
        dismissToast(id);
      }, duration);
      timersRef.current.set(id, timer);
    },
    [dismissToast],
  );

  return (
    <ToastContext.Provider value={{ toasts, showToast, dismissToast }}>
      {children}
    </ToastContext.Provider>
  );
};

export const useToast = (): ToastContextValue => {
  const ctx = useContext(ToastContext);
  if (!ctx) {
    throw new Error('useToast must be used within a ToastProvider');
  }
  return ctx;
};
