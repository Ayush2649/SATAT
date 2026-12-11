"use client";
import { createContext, useContext, useState, useCallback, useEffect } from "react";
import { CheckCircle2, XCircle, Info, AlertTriangle, X } from "lucide-react";
import { cn } from "@/lib/utils";

type ToastType = "success" | "error" | "info" | "warning";

export interface ToastOptions {
  /** One inline action, e.g. Undo. Tapping it runs onClick and closes the toast. */
  action?: { label: string; onClick: () => void };
  /** How long the toast stays up. Defaults to 3.5 s. */
  durationMs?: number;
}

interface ToastItem extends ToastOptions {
  id: string;
  message: string;
  type: ToastType;
}

export type ToastFn = (msg: string, type?: ToastType, options?: ToastOptions) => void;

const ToastContext = createContext<{ toast: ToastFn }>({
  toast: () => {},
});

export function useToast() {
  return useContext(ToastContext);
}

const icons = {
  success: CheckCircle2,
  error: XCircle,
  info: Info,
  warning: AlertTriangle,
};

const statusColors: Record<ToastType, string> = {
  success: "var(--status-success)",
  error: "var(--status-danger)",
  info: "var(--status-info)",
  warning: "var(--status-warning)",
};

function ToastItem({ toast, onRemove }: { toast: ToastItem; onRemove: (id: string) => void }) {
  const [visible, setVisible] = useState(false);
  const Icon = icons[toast.type];

  // Errors stay longer; hovering or focusing a toast pauses its timer.
  const [paused, setPaused] = useState(false);
  const duration = toast.durationMs ?? (toast.type === "error" || toast.type === "warning" ? 6000 : 3500);

  useEffect(() => {
    // Trigger enter animation
    requestAnimationFrame(() => setVisible(true));
  }, []);

  useEffect(() => {
    if (paused) return;
    const timer = setTimeout(() => {
      setVisible(false);
      setTimeout(() => onRemove(toast.id), 300);
    }, duration);
    return () => clearTimeout(timer);
  }, [toast.id, duration, paused, onRemove]);

  const close = () => {
    setVisible(false);
    setTimeout(() => onRemove(toast.id), 300);
  };

  return (
    <div
      role={toast.type === "error" || toast.type === "warning" ? "alert" : undefined}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
      className={cn(
        "flex items-center gap-3 px-4 py-3 rounded-lg border max-w-sm w-full text-sm font-medium",
        "transition-all duration-150 ease-out",
        visible ? "opacity-100 translate-y-0" : "opacity-0 translate-y-1"
      )}
      style={{
        background: "var(--surface-0)",
        borderColor: `color-mix(in srgb, ${statusColors[toast.type]} 35%, var(--border))`,
        color: "var(--text-1)",
        boxShadow: "var(--shadow-dialog)",
      }}
    >
      <Icon className="w-4 h-4 flex-shrink-0" style={{ color: statusColors[toast.type] }} />
      <span className="flex-1 leading-snug">{toast.message}</span>
      {toast.action && (
        <button
          type="button"
          onClick={() => {
            toast.action?.onClick();
            close();
          }}
          className="flex-shrink-0 -my-2 px-3 py-2 min-h-[40px] rounded-full text-sm font-bold text-[#2D6A4F] dark:text-[#34D399] hover:bg-black/5 dark:hover:bg-white/10"
        >
          {toast.action.label}
        </button>
      )}
      <button
        onClick={close}
        type="button"
        className="flex-shrink-0 -my-3 -mr-3 w-11 h-11 inline-flex items-center justify-center opacity-60 hover:opacity-100 transition-opacity"
        aria-label="Dismiss notification"
      >
        <X className="w-3.5 h-3.5" />
      </button>
    </div>
  );
}

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const toast = useCallback<ToastFn>((message, type = "success", options) => {
    const id = Math.random().toString(36).slice(2);
    setToasts((prev) => {
      // Same message already showing (e.g. a double tap): don't stack a copy.
      if (!options?.action && prev.some((t) => t.message === message && t.type === type)) return prev;
      // Keep at most 3 on screen; the oldest goes first.
      return [...prev, { id, message, type, ...options }].slice(-3);
    });
  }, []);

  const remove = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  return (
    <ToastContext.Provider value={{ toast }}>
      {children}
      {/* Toast portal */}
      {/* Above sheets (z 9999) and clear of the bottom nav + iPhone home indicator. */}
      <div
        role="status"
        aria-live="polite"
        className="fixed right-4 left-4 sm:left-auto md:!bottom-6 z-[10000] flex flex-col gap-2 items-end pointer-events-none"
        style={{ bottom: "calc(6.5rem + env(safe-area-inset-bottom, 0px))" }}
      >
        {toasts.map((t) => (
          <div key={t.id} className="pointer-events-auto">
            <ToastItem toast={t} onRemove={remove} />
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}
