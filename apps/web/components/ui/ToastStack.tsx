'use client';
import { AnimatePresence, motion } from 'framer-motion';
import { X, CheckCircle, AlertCircle, Info, AlertTriangle } from 'lucide-react';
import { useUIStore } from '@/stores/useUIStore';

const icons = {
  success: <CheckCircle  size={15} className="text-green-400" />,
  error:   <AlertCircle  size={15} className="text-red-400" />,
  warning: <AlertTriangle size={15} className="text-yellow-400" />,
  info:    <Info          size={15} className="text-[hsl(var(--accent))]" />,
};

const borders = {
  success: 'border-green-500/30',
  error:   'border-red-500/30',
  warning: 'border-yellow-500/30',
  info:    'border-[hsl(var(--accent)/0.3)]',
};

export function ToastStack() {
  const { toasts, removeToast } = useUIStore();

  return (
    <div className="fixed bottom-4 right-4 z-[100] flex flex-col gap-2 pointer-events-none">
      <AnimatePresence>
        {toasts.map((t) => (
          <motion.div
            key={t.id}
            className={`pointer-events-auto flex items-center gap-3 px-4 py-3 rounded-2xl
              bg-black/80 backdrop-blur-xl border ${borders[t.type]} shadow-2xl max-w-xs`}
            initial={{ opacity: 0, x: 60, scale: 0.9 }}
            animate={{ opacity: 1, x: 0,  scale: 1 }}
            exit={{ opacity: 0, x: 60, scale: 0.9 }}
            transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
            // auto-dismiss after 4s
            onAnimationComplete={() => {
              setTimeout(() => removeToast(t.id), 4000);
            }}
          >
            {icons[t.type]}
            <p className="text-sm text-white/80 flex-1">{t.message}</p>
            <button onClick={() => removeToast(t.id)}
              className="text-white/30 hover:text-white/70 transition-colors ml-1">
              <X size={13} />
            </button>
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  );
}
