'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { LogIn, User, Lock } from 'lucide-react';
import { GlassCard }    from '@/components/glass/GlassCard';
import { GlassInput }   from '@/components/glass/GlassInput';
import { GlassButton }  from '@/components/glass/GlassButton';
import { useAuthStore } from '@/stores/useAuthStore';
import { useUIStore }   from '@/stores/useUIStore';

export default function LoginPage() {
  const router        = useRouter();
  const { login }     = useAuthStore();
  const { addToast }  = useUIStore();
  const [form, setForm]     = useState({ username: '', password: '' });
  const [error, setError]   = useState('');
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res  = await fetch('/api/auth/login', {
        method:  'POST',
        headers: { 'Content-Type': 'application/json' },
        body:    JSON.stringify(form),
      });
      const data = await res.json();
      if (!data.ok) { setError(data.error || 'Error al iniciar sesión'); return; }
      login(data.user);
      router.push('/');
    } catch {
      setError('Error de conexión');
    } finally {
      setLoading(false);
    }
  };

  return (
    <GlassCard intensity="lg" shimmer className="p-8">
      {/* Logo */}
      <div className="text-center mb-8">
        <div className="text-4xl mb-3">🌙</div>
        <h1 className="text-xl font-bold text-white/90">The Midnight Archive</h1>
        <p className="text-sm text-white/40 mt-1">Inicia sesión para continuar</p>
      </div>

      <form onSubmit={handleSubmit} className="space-y-4">
        <GlassInput
          label="Usuario"
          placeholder="tu_usuario"
          value={form.username}
          onChange={(e) => setForm((f) => ({ ...f, username: e.target.value }))}
          icon={<User size={14} />}
          autoComplete="username"
          required
        />
        <GlassInput
          label="Contraseña"
          type="password"
          placeholder="••••••"
          value={form.password}
          onChange={(e) => setForm((f) => ({ ...f, password: e.target.value }))}
          icon={<Lock size={14} />}
          autoComplete="current-password"
          required
        />

        {error && (
          <p className="text-xs text-red-400 bg-red-500/10 border border-red-500/20 rounded-xl px-3 py-2">
            {error}
          </p>
        )}

        <GlassButton type="submit" variant="solid" size="lg" loading={loading} className="w-full mt-2">
          <LogIn size={16} />
          Entrar
        </GlassButton>
      </form>

      <p className="text-center text-xs text-white/30 mt-6">
        ¿No tienes cuenta?{' '}
        <Link href="/register" className="text-[hsl(var(--accent))] hover:underline">
          Regístrate
        </Link>
      </p>
    </GlassCard>
  );
}
