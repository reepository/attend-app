import type { ButtonHTMLAttributes } from 'react';
import { cn } from '@/lib/utils';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'outline' | 'destructive';
export type ButtonSize = 'default' | 'sm' | 'lg' | 'icon' | 'icon-sm' | 'icon-lg';
export type ButtonRadius = 'sm' | 'md' | 'lg' | 'xl' | '2xl' | 'full';

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  radius?: ButtonRadius;
}

export const colorVariants: Record<ButtonVariant, string> = {
  primary:
    'bg-linear-to-t from-primary to-mauve-500 via-mauve-800 text-primary-foreground shadow-xs hover:bg-primary/90 border border-mauve-50',
  secondary: 'bg-secondary text-secondary-foreground shadow-xs hover:bg-mist-200',
  ghost: 'text-accent-foreground hover:bg-accent hover:text-accent-foreground',
  outline:
    'text-accent-foreground border border-input bg-background shadow-xs hover:bg-accent hover:text-accent-foreground',
  destructive:
    'bg-destructive text-white shadow-xs hover:bg-destructive/90 border border-destructive',
};

export const sizeVariants: Record<ButtonSize, string> = {
  default: 'px-4 py-2 text-sm',
  sm: 'px-3 py-1.5 text-sm',
  lg: 'px-6 py-3 text-lg',
  icon: 'h-8 w-8 rounded-lg',
  'icon-sm': 'h-6 w-6 rounded-lg',
  'icon-lg': 'h-10 w-10 rounded-lg',
};

export const radiusVariants: Record<ButtonRadius, string> = {
  sm: 'rounded-sm',
  md: 'rounded-md',
  lg: 'rounded-lg',
  xl: 'rounded-xl',
  '2xl': 'rounded-2xl',
  full: 'rounded-full',
};

export const buttonVariants = ({
  variant = 'primary',
  size = 'default',
  radius = 'lg',
}: {
  variant?: ButtonVariant;
  size?: ButtonSize;
  radius?: ButtonRadius;
} = {}) =>
  cn(
    'relative active:scale-98 transition-all cursor-pointer disabled:cursor-not-allowed disabled:opacity-50 flex items-center justify-center gap-2.5 text-sm font-medium',
    colorVariants[variant],
    sizeVariants[size],
    radiusVariants[radius]
  );

export function Button({
  className,
  variant = 'primary',
  size = 'default',
  radius = 'md',
  type = 'button',
  ...props
}: ButtonProps) {
  return (
    <button
      type={type}
      className={cn(buttonVariants({ variant, size, radius }), className)}
      {...props}
    />
  );
}

