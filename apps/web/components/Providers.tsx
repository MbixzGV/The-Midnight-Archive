'use client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useEffect, useRef, useState }      from 'react';
import { useAuthStore }   from '@/stores/useAuthStore';
import { useAccentColor } from '@/hooks/useAccentColor';
import { ToastStack }     from '@/components/ui/ToastStack';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime:    30_000,
      gcTime:       5 * 60_000,
      retry:        2,
      refetchOnWindowFocus: false,
    },
  },
});

function AccentApplier() {
  useAccentColor();
  return null;
}

export function Providers({ children }: { children: React.ReactNode }) {
  return (
    <QueryClientProvider client={queryClient}>
      <AccentApplier />
      {children}
      <ToastStack />
    </QueryClientProvider>
  );
}
