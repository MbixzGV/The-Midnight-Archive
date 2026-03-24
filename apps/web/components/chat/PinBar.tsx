'use client';
import { useState } from 'react';
import { Pin, ChevronDown, ChevronUp } from 'lucide-react';
import type { Message } from '@/lib/types';

interface PinBarProps {
  pins:        Message[];
  channelKey:  string;
}

export function PinBar({ pins, channelKey }: PinBarProps) {
  const [expanded, setExpanded] = useState(false);
  const shown = expanded ? pins : pins.slice(0, 1);

  return (
    <div className="border-b border-white/8 bg-[hsl(var(--accent)/0.05)] px-4 py-2">
      <div className="flex items-center gap-2 mb-1">
        <Pin size={12} className="text-[hsl(var(--accent))]" />
        <span className="text-xs font-medium text-[hsl(var(--accent))]">
          {pins.length} mensaje{pins.length !== 1 ? 's' : ''} fijado{pins.length !== 1 ? 's' : ''}
        </span>
        {pins.length > 1 && (
          <button onClick={() => setExpanded((v) => !v)} className="ml-auto text-white/40 hover:text-white/70">
            {expanded ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
          </button>
        )}
      </div>
      {shown.map((msg) => (
        <div key={msg.id} className="text-xs text-white/50 truncate pl-4">
          <span className="font-medium text-white/70">{msg.from}:</span>{' '}
          {msg.text || (msg.image ? '[imagen]' : '[archivo]')}
        </div>
      ))}
    </div>
  );
}
