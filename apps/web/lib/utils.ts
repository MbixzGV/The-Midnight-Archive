import { type ClassValue, clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';

/** Merge Tailwind classes safely */
export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/** DM key — MUST match server.js: [a,b].sort().join('::') */
export function dmKey(a: string, b: string): string {
  return [a, b].sort().join('::');
}

/** Format timestamp to HH:MM */
export function formatTime(ts: number): string {
  return new Intl.DateTimeFormat('es-CL', {
    hour:   '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(new Date(ts));
}

/** Format timestamp to relative (hace X min) */
export function formatRelative(ts: number): string {
  const diff = Date.now() - ts;
  const min  = Math.floor(diff / 60_000);
  if (min < 1)   return 'ahora';
  if (min < 60)  return `hace ${min} min`;
  const hr = Math.floor(min / 60);
  if (hr  < 24)  return `hace ${hr}h`;
  const d  = Math.floor(hr / 24);
  return `hace ${d}d`;
}

/** Validate username: 3-20 chars, alphanumeric + underscore */
export function isValidUsername(name: string): boolean {
  return /^[a-zA-Z0-9_]{3,20}$/.test(name);
}

/** Validate password: min 6 chars */
export function isValidPassword(pw: string): boolean {
  return pw.length >= 6;
}

/** Generate a short unique id for optimistic updates */
export function tempId(): string {
  return `temp-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

/** Debounce */
export function debounce<T extends (...args: any[]) => any>(fn: T, ms: number): T {
  let timer: ReturnType<typeof setTimeout>;
  return ((...args: any[]) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), ms);
  }) as T;
}

/** Clamp number */
export function clamp(val: number, min: number, max: number): number {
  return Math.min(Math.max(val, min), max);
}
