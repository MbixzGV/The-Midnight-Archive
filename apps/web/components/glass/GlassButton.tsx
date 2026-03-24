'use client';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/lib/utils';
import { motion, type HTMLMotionProps } from 'framer-motion';

const glassButtonVariants = cva(
  'inline-flex items-center justify-center gap-2 rounded-xl font-medium transition-all duration-200 select-none disabled:opacity-40 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[hsl(var(--accent)/0.6)]',
  {
    variants: {
      variant: {
        default:     'bg-white/8 border border-white/10 text-white/90 hover:bg-white/14 hover:border-white/20 active:scale-[0.97]',
        accent:      'bg-[hsl(var(--accent)/0.18)] border border-[hsl(var(--accent)/0.35)] text-[hsl(var(--accent))] hover:bg-[hsl(var(--accent)/0.28)] active:scale-[0.97]',
        solid:       'bg-[hsl(var(--accent))] border border-[hsl(var(--accent))] text-[hsl(var(--accent-foreground))] hover:opacity-90 active:scale-[0.97]',
        destructive: 'bg-red-500/15 border border-red-500/30 text-red-400 hover:bg-red-500/25 active:scale-[0.97]',
        ghost:       'border border-transparent text-white/60 hover:text-white/90 hover:bg-white/8 active:scale-[0.97]',
      },
      size: {
        sm:   'h-7  px-3 text-xs',
        md:   'h-9  px-4 text-sm',
        lg:   'h-11 px-6 text-base',
        icon: 'h-8  w-8  text-sm',
      },
    },
    defaultVariants: { variant: 'default', size: 'md' },
  }
);

interface GlassButtonProps
  extends Omit<HTMLMotionProps<'button'>, 'children'>,
    VariantProps<typeof glassButtonVariants> {
  children?: React.ReactNode;
  loading?:  boolean;
}

export function GlassButton({
  className, variant, size, loading, disabled, children, ...props
}: GlassButtonProps) {
  return (
    <motion.button
      whileTap={{ scale: 0.97 }}
      disabled={disabled || loading}
      className={cn(glassButtonVariants({ variant, size }), className)}
      {...props}
    >
      {loading && (
        <span className="w-3.5 h-3.5 rounded-full border-2 border-current border-t-transparent animate-spin" />
      )}
      {children}
    </motion.button>
  );
}
