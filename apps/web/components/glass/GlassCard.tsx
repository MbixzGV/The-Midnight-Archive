'use client';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/lib/utils';
import { motion, type HTMLMotionProps } from 'framer-motion';

const glassCardVariants = cva(
  'relative overflow-hidden rounded-2xl border transition-all duration-300',
  {
    variants: {
      intensity: {
        sm: 'bg-black/8  backdrop-blur-[7px]  saturate-[140%] border-white/10',
        md: 'bg-black/12 backdrop-blur-[16px] saturate-[150%] border-white/10 shadow-[0_20px_60px_rgba(0,0,0,0.22),inset_0_1px_0_rgba(255,255,255,0.09)]',
        lg: 'bg-black/18 backdrop-blur-[24px] saturate-[160%] border-white/[0.15] shadow-[0_28px_72px_rgba(0,0,0,0.68),inset_0_1px_0_rgba(255,255,255,0.1)]',
      },
      hover: {
        none: '',
        lift: 'hover:-translate-y-0.5 hover:shadow-[0_32px_80px_rgba(0,0,0,0.72)]',
        glow: 'hover:border-[hsl(var(--accent)/0.4)] hover:shadow-[0_0_30px_hsl(var(--accent)/0.15)]',
      },
      interactive: {
        false: '',
        true:  'cursor-pointer active:scale-[0.98]',
      },
    },
    defaultVariants: {
      intensity:   'md',
      hover:       'lift',
      interactive: false,
    },
  }
);

interface GlassCardProps
  extends Omit<HTMLMotionProps<'div'>, 'children'>,
    VariantProps<typeof glassCardVariants> {
  shimmer?:   boolean;
  innerGlow?: boolean;
  children:   React.ReactNode;
}

export function GlassCard({
  className, intensity, hover, interactive,
  shimmer = false, innerGlow = false, children, ...props
}: GlassCardProps) {
  return (
    <motion.div
      className={cn(glassCardVariants({ intensity, hover, interactive }), className)}
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
      {...props}
    >
      {shimmer && (
        <div className="absolute top-0 left-[10%] right-[10%] h-px bg-gradient-to-r from-transparent via-white/35 to-transparent pointer-events-none" />
      )}
      {innerGlow && (
        <div
          className="absolute bottom-0 left-0 right-0 h-[60px] rounded-b-2xl pointer-events-none"
          style={{ background: 'linear-gradient(to top, hsl(var(--accent)/0.04), transparent)' }}
        />
      )}
      {children}
    </motion.div>
  );
}
