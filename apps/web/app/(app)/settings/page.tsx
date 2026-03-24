'use client';
import { useSettingsStore } from '@/stores/useSettingsStore';
import { useAccentColor }   from '@/hooks/useAccentColor';
import { GlassCard }        from '@/components/glass/GlassCard';
import { ACCENT_PRESETS }   from '@/lib/constants';
import { cn }               from '@/lib/utils';

function Toggle({ value, onChange, label, description }: {
  value: boolean; onChange: (v: boolean) => void; label: string; description?: string;
}) {
  return (
    <div className="flex items-center justify-between py-3 border-b border-white/5 last:border-0">
      <div>
        <p className="text-sm text-white/80">{label}</p>
        {description && <p className="text-xs text-white/30 mt-0.5">{description}</p>}
      </div>
      <button
        onClick={() => onChange(!value)}
        className={cn(
          'w-10 h-5.5 rounded-full relative transition-colors duration-200 shrink-0 ml-4',
          value ? 'bg-[hsl(var(--accent))]' : 'bg-white/10'
        )}
        style={{ height: '22px' }}
      >
        <span className={cn(
          'absolute top-0.5 w-4 h-4 bg-white rounded-full shadow transition-transform duration-200',
          value ? 'translate-x-5' : 'translate-x-0.5'
        )} />
      </button>
    </div>
  );
}

export default function SettingsPage() {
  const s = useSettingsStore();
  const { accentColor, setAccentColor } = useAccentColor();

  return (
    <div className="flex-1 overflow-y-auto p-6 max-w-2xl mx-auto w-full">
      <h1 className="text-xl font-bold text-white/90 mb-6">Configuración</h1>

      {/* Apariencia */}
      <GlassCard intensity="sm" hover="none" className="p-5 mb-4">
        <h2 className="text-sm font-semibold text-white/60 uppercase tracking-wider mb-4">Apariencia</h2>
        <div>
          <p className="text-sm text-white/80 mb-3">Color de acento</p>
          <div className="flex gap-2 flex-wrap">
            {ACCENT_PRESETS.map((p) => (
              <button
                key={p.hex}
                onClick={() => setAccentColor(p.hex)}
                title={p.name}
                className={cn(
                  'w-8 h-8 rounded-full border-2 transition-all',
                  accentColor === p.hex ? 'border-white scale-110' : 'border-transparent hover:scale-105'
                )}
                style={{ backgroundColor: p.hex }}
              />
            ))}
          </div>
        </div>
      </GlassCard>

      {/* Audio */}
      <GlassCard intensity="sm" hover="none" className="p-5 mb-4">
        <h2 className="text-sm font-semibold text-white/60 uppercase tracking-wider mb-2">Audio</h2>

        <div className="mb-4">
          <p className="text-sm text-white/80 mb-2">Supresión de ruido</p>
          <div className="flex gap-2">
            {(['rnnoise', 'browser', 'none'] as const).map((v) => (
              <button
                key={v}
                onClick={() => s.set({ noiseSuppression: v })}
                className={cn(
                  'px-3 py-1.5 rounded-lg text-xs border transition-all',
                  s.noiseSuppression === v
                    ? 'bg-[hsl(var(--accent)/0.2)] border-[hsl(var(--accent)/0.4)] text-[hsl(var(--accent))]'
                    : 'bg-white/5 border-white/10 text-white/50 hover:bg-white/8'
                )}
              >
                {v === 'rnnoise' ? 'RNNoise (neural)' : v === 'browser' ? 'Navegador' : 'Ninguna'}
              </button>
            ))}
          </div>
          {s.noiseSuppression === 'rnnoise' && (
            <p className="text-[11px] text-white/30 mt-1.5">
              Requiere headers COOP/COEP — ya configurados en next.config.ts
            </p>
          )}
        </div>

        <Toggle value={s.highPassFilter} onChange={(v) => s.set({ highPassFilter: v })}
          label="Filtro paso alto (80Hz)" description="Elimina ruidos de baja frecuencia" />
        <Toggle value={s.compressor}     onChange={(v) => s.set({ compressor: v })}
          label="Compresor dinámico" description="Iguala el volumen de voz" />
        <Toggle value={s.echoCancellation} onChange={(v) => s.set({ echoCancellation: v })}
          label="Cancelación de eco" />
        <Toggle value={s.autoGainControl} onChange={(v) => s.set({ autoGainControl: v })}
          label="Control automático de ganancia" />
        <Toggle value={s.pushToTalk} onChange={(v) => s.set({ pushToTalk: v })}
          label="Push-to-talk" description={`Tecla: ${s.pushToTalkKey}`} />

        {/* Volumes */}
        {(['inputVolume', 'outputVolume'] as const).map((key) => (
          <div key={key} className="py-3 border-b border-white/5 last:border-0">
            <div className="flex items-center justify-between mb-2">
              <p className="text-sm text-white/80">
                {key === 'inputVolume' ? 'Volumen entrada (mic)' : 'Volumen salida'}
              </p>
              <span className="text-xs text-white/40">{s[key]}%</span>
            </div>
            <input type="range" min={0} max={200} value={s[key]}
              onChange={(e) => s.set({ [key]: +e.target.value })}
              className="w-full accent-[hsl(var(--accent))]" />
          </div>
        ))}
      </GlassCard>

      {/* Push-to-talk key */}
      {s.pushToTalk && (
        <GlassCard intensity="sm" hover="none" className="p-5 mb-4">
          <h2 className="text-sm font-semibold text-white/60 uppercase tracking-wider mb-3">Tecla Push-to-talk</h2>
          <button
            onKeyDown={(e) => { e.preventDefault(); s.set({ pushToTalkKey: e.code }); }}
            className="px-4 py-2 rounded-xl border border-[hsl(var(--accent)/0.3)] bg-[hsl(var(--accent)/0.1)] text-[hsl(var(--accent))] text-sm focus:outline-none focus:ring-2 focus:ring-[hsl(var(--accent)/0.5)]"
            tabIndex={0}
          >
            Presiona una tecla: <strong>{s.pushToTalkKey}</strong>
          </button>
        </GlassCard>
      )}
    </div>
  );
}
