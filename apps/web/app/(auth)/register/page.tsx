'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { UserPlus, User, Lock } from 'lucide-react';
import { GlassCard }   from '@/components/glass/GlassCard';
import { GlassInput }  from '@/components/glass/GlassInput';
import { GlassButton } from '@/components/glass/GlassButton';
import { useAuthStore } from '@/stores/useAuthStore';
import { isValidUsername, isValidPassword } from '@/lib/utils';

export default function RegisterPage() {
  const router    = useRouter();
  const { login } = useAuthStore();
  const [form, setForm]     = useState({ username: '', password: '', confirm: '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(false);

  const validate = () => {
    const e: Record<string, string> = {};
    if (!isValidUsername(form.username))
      e.username = 'Solo letras, números y guión bajo. 3-20 caracteres.';
    if (!isValidPassword(form.password))
      e.password = 'Mínimo 6 caracteres.';
    if (form.password !== form.confirm)
      e.confirm = 'Las contraseñas no coinciden.';
    setErrors(e);
    return Object.keys(e).length === 0;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!validate()) return;
    setLoading(true);
    try {
      const res  = await fetch('/api/auth/register', {
        method:  'POST',
        headers: { 'Content-Type': 'application/json' },
        body:    JSON.stringify({ username: form.username, password: form.password }),
      });
      const data = await res.json();
      if (!data.ok) {
        setErrors({ username: data.error || 'Error al registrarse' });
        return;
      }
      login(data.user);
      router.push('/');
    } catch {
      setErrors({ username: 'Error de conexión' });
    } finally {
      setLoading(false);
    }
  };

  const f = (field: keyof typeof form) => ({
    value:    form[field],
    onChange: (e: React.ChangeEvent<HTMLInputElement>) =>
      setForm((prev) => ({ ...prev, [field]: e.target.value })),
    error: errors[field],
  });

  return (
    <GlassCard intensity="lg" shimmer className="p-8">
      <div className="text-center mb-8">
        <div className="text-4xl mb-3">🌙</div>
        <h1 className="text-xl font-bold text-white/90">Crear cuenta</h1>
        <p className="text-sm text-white/40 mt-1">Únete a The Midnight Archive</p>
      </div>

      <form onSubmit={handleSubmit} className="space-y-4">
        <GlassInput label="Usuario" placeholder="mi_usuario" autoComplete="username"
          icon={<User size={14} />} required {...f('username')} />
        <GlassInput label="Contraseña" type="password" placeholder="••••••"
          autoComplete="new-password" icon={<Lock size={14} />} required {...f('password')} />
        <GlassInput label="Confirmar contraseña" type="password" placeholder="••••••"
          autoComplete="new-password" icon={<Lock size={14} />} required {...f('confirm')} />

        <GlassButton type="submit" variant="solid" size="lg" loading={loading} className="w-full mt-2">
          <UserPlus size={16} />
          Registrarse
        </GlassButton>
      </form>

      <p className="text-center text-xs text-white/30 mt-6">
        ¿Ya tienes cuenta?{' '}
        <Link href="/login" className="text-[hsl(var(--accent))] hover:underline">
          Inicia sesión
        </Link>
      </p>
    </GlassCard>
  );
}
