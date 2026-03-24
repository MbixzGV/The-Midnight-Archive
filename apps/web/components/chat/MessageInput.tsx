'use client';
import { useState, useRef, useCallback } from 'react';
import { Send, ImagePlus, Smile } from 'lucide-react';
import { cn, tempId } from '@/lib/utils';
import { useAuthStore }  from '@/stores/useAuthStore';
import { usePresence }   from '@/hooks/usePresence';
import { MAX_UPLOAD_BYTES } from '@/lib/constants';
import { useUIStore }    from '@/stores/useUIStore';

interface MessageInputProps {
  channelKey:  string;
  placeholder: string;
  onSend:      (payload: { text?: string; image?: string; ts: number; id: string }) => void;
  disabled?:   boolean;
}

export function MessageInput({ channelKey, placeholder, onSend, disabled }: MessageInputProps) {
  const [text, setText]       = useState('');
  const [uploading, setUploading] = useState(false);
  const fileRef               = useRef<HTMLInputElement>(null);
  const { onKeystroke, onSubmit } = usePresence(channelKey);
  const { user }              = useAuthStore();
  const { addToast }          = useUIStore();

  const handleSend = useCallback(() => {
    const trimmed = text.trim();
    if (!trimmed || !user) return;
    onSend({ text: trimmed, ts: Date.now(), id: tempId() });
    setText('');
    onSubmit();
  }, [text, user, onSend, onSubmit]);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  const handleFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > MAX_UPLOAD_BYTES) {
      addToast('Imagen muy grande (máx 10MB)', 'error');
      return;
    }
    setUploading(true);
    try {
      const fd  = new FormData();
      fd.append('file', file);
      const res = await fetch('/api/upload', { method: 'POST', body: fd });
      const { url } = await res.json();
      onSend({ image: url, ts: Date.now(), id: tempId() });
    } catch {
      addToast('Error al subir imagen', 'error');
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  return (
    <div className="px-4 pb-4 pt-2">
      <div className="flex items-end gap-2 bg-white/5 border border-white/10 rounded-2xl px-3 py-2 focus-within:border-[hsl(var(--accent)/0.4)] transition-all">
        {/* File upload */}
        <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={handleFile} />
        <button
          onClick={() => fileRef.current?.click()}
          disabled={uploading || disabled}
          className="shrink-0 p-1.5 rounded-lg text-white/40 hover:text-white/80 hover:bg-white/8 transition-all disabled:opacity-30"
        >
          {uploading
            ? <span className="w-4 h-4 rounded-full border-2 border-white/40 border-t-transparent animate-spin block" />
            : <ImagePlus size={16} />
          }
        </button>

        {/* Textarea */}
        <textarea
          rows={1}
          value={text}
          disabled={disabled}
          placeholder={placeholder}
          className={cn(
            'flex-1 resize-none bg-transparent text-sm text-white/90 placeholder:text-white/30',
            'outline-none leading-5 max-h-32 overflow-y-auto py-1',
            'disabled:opacity-40'
          )}
          onChange={(e) => { setText(e.target.value); onKeystroke(); }}
          onKeyDown={handleKeyDown}
          style={{ height: 'auto', minHeight: '24px' }}
          onInput={(e) => {
            const el = e.currentTarget;
            el.style.height = 'auto';
            el.style.height = el.scrollHeight + 'px';
          }}
        />

        {/* Send */}
        <button
          onClick={handleSend}
          disabled={!text.trim() || disabled}
          className="shrink-0 p-1.5 rounded-lg text-[hsl(var(--accent))] hover:bg-[hsl(var(--accent)/0.15)] transition-all disabled:opacity-30"
        >
          <Send size={16} />
        </button>
      </div>
    </div>
  );
}
