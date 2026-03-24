import dynamic from 'next/dynamic';

// Lazy-load AdminPanel — no necesitamos su bundle en la carga inicial
const AdminPanel = dynamic(
  () => import('@/components/admin/AdminPanel').then((m) => m.AdminPanel),
  {
    loading: () => (
      <div className="flex items-center justify-center h-full text-white/30 text-sm gap-2">
        <span className="w-4 h-4 rounded-full border-2 border-white/30 border-t-transparent animate-spin" />
        Cargando panel…
      </div>
    ),
    ssr: false,
  }
);

export default function AdminPage() {
  return (
    <div className="flex flex-col h-full">
      <AdminPanel />
    </div>
  );
}
