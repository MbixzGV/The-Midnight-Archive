'use client';
import { useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { cn } from '@/lib/utils';

export interface ContextMenuItem {
  label:     string;
  icon?:     React.ReactNode;
  onClick:   () => void;
  danger?:   boolean;
  disabled?: boolean;
  divider?:  boolean;
}

interface GlassContextMenuProps {
  items:    ContextMenuItem[];
  x:        number;
  y:        number;
  open:     boolean;
  onClose:  () => void;
}

export function GlassContextMenu({ items, x, y, open, onClose }: GlassContextMenuProps) {
  const ref = useRef<HTMLDivElement>(null);

  // Close on outside click or Escape
  useEffect(() => {
    if (!open) return;
    const onKey   = (e: KeyboardEvent)  => { if (e.key === 'Escape') onClose(); };
    const onClick = (e: MouseEvent)     => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    };
    window.addEventListener('keydown',   onKey);
    window.addEventListener('mousedown', onClick);
    return () => {
      window.removeEventListener('keydown',   onKey);
      window.removeEventListener('mousedown', onClick);
    };
  }, [open, onClose]);

  // Adjust position to stay within viewport
  const style: React.CSSProperties = {
    position: 'fixed',
    left:     Math.min(x, window.innerWidth  - 200),
    top:      Math.min(y, window.innerHeight - items.length * 36 - 16),
    zIndex:   999,
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          ref={ref}
          style={style}
          className="w-48 bg-black/85 backdrop-blur-xl border border-white/12 rounded-2xl shadow-2xl overflow-hidden py-1.5"
          initial={{ opacity: 0, scale: 0.88, y: -6 }}
          animate={{ opacity: 1, scale: 1,    y: 0  }}
          exit={{ opacity: 0, scale: 0.88, y: -6 }}
          transition={{ duration: 0.14, ease: [0.16, 1, 0.3, 1] }}
        >
          {items.map((item, i) => (
            item.divider
              ? <div key={i} className="my-1 mx-3 h-px bg-white/8" />
              : (
                <button
                  key={i}
                  disabled={item.disabled}
                  onClick={() => { item.onClick(); onClose(); }}
                  className={cn(
                    'w-full flex items-center gap-2.5 px-3 py-2 text-sm text-left transition-all',
                    item.danger
                      ? 'text-red-400 hover:bg-red-500/10'
                      : 'text-white/75 hover:bg-white/8 hover:text-white/95',
                    item.disabled && 'opacity-35 cursor-not-allowed'
                  )}
                >
                  {item.icon && (
                    <span className="shrink-0 w-4 h-4 flex items-center justify-center opacity-70">
                      {item.icon}
                    </span>
                  )}
                  {item.label}
                </button>
              )
          ))}
        </motion.div>
      )}
    </AnimatePresence>
  );
}

/** Hook to manage context menu state */
export function useContextMenu() {
  const [state, setState] = (
    require('react') as typeof import('react')
  ).useState<{ open: boolean; x: number; y: number }>({ open: false, x: 0, y: 0 });

  const open = (e: React.MouseEvent) => {
    e.preventDefault();
    setState({ open: true, x: e.clientX, y: e.clientY });
  };

  const close = () => setState((s) => ({ ...s, open: false }));

  return { ...state, open, close };
}
