'use client';
import { useEffect }    from 'react';
import { useRouter }    from 'next/navigation';
import { Menu }         from 'lucide-react';
import { useAuthStore } from '@/stores/useAuthStore';
import { useUIStore }   from '@/stores/useUIStore';
import { useSocket }    from '@/hooks/useSocket';
import { Sidebar }      from '@/components/sidebar/Sidebar';

/** Boots the socket connection once the user is authenticated */
function SocketInit() {
  useSocket(); // side-effect: creates socket, registers all listeners
  return null;
}

export default function AppLayout({ children }: { children: React.ReactNode }) {
  const router            = useRouter();
  const { isAuthenticated } = useAuthStore();
  const { sidebarOpen, setSidebarOpen } = useUIStore();

  // Redirect to login if not authenticated
  useEffect(() => {
    if (!isAuthenticated) router.replace('/login');
  }, [isAuthenticated, router]);

  if (!isAuthenticated) return null;

  return (
    <div className="flex h-screen overflow-hidden relative">
      {/* Background gradient */}
      <div className="fixed inset-0 pointer-events-none z-0"
        style={{ background: 'radial-gradient(ellipse at 20% 50%, hsl(170 80% 8% / 0.25) 0%, #0a0a0a 60%)' }}
      />

      {/* Socket bootstrap (no render) */}
      <SocketInit />

      {/* Sidebar */}
      <Sidebar />

      {/* Main content */}
      <main className="flex-1 flex flex-col min-w-0 relative z-10 overflow-hidden">
        {/* Mobile toggle */}
        <button
          className="md:hidden absolute top-3 left-3 z-20 p-2 rounded-xl bg-white/8 border border-white/10 text-white/60"
          onClick={() => setSidebarOpen(!sidebarOpen)}
        >
          <Menu size={16} />
        </button>

        {children}
      </main>
    </div>
  );
}
