import Link from "next/link";
import { forwardRef, type ButtonHTMLAttributes, type ComponentProps } from "react";
import { Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";

type Variant = "primary" | "glass" | "ghost" | "danger" | "white";
type Size = "lg" | "md" | "sm" | "icon" | "icon-lg";

const base =
  "relative inline-flex select-none items-center justify-center gap-2 whitespace-nowrap font-semibold transition-[transform,opacity,background-color,box-shadow] duration-150 active:scale-[0.97] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--brand)] disabled:pointer-events-none disabled:opacity-50";

const variants: Record<Variant, string> = {
  primary: "bg-brand-gradient text-on-brand shadow-[inset_0_1px_0_rgb(255_255_255/0.16)] hover:brightness-[1.08]",
  glass: "bg-white/[0.06] text-white ring-1 ring-inset ring-edge hover:bg-white/[0.1]",
  ghost: "text-white/80 hover:bg-white/8 hover:text-white",
  danger: "bg-rose-500/15 text-rose-200 border border-rose-400/25 hover:bg-rose-500/25",
  white: "bg-white text-ink-950 hover:bg-white/90",
};

const sizes: Record<Size, string> = {
  lg: "h-14 rounded-2xl px-6 text-base",
  md: "h-12 rounded-2xl px-5 text-[15px]",
  sm: "h-10 rounded-xl px-4 text-sm",
  icon: "h-11 w-11 rounded-full",
  "icon-lg": "h-14 w-14 rounded-full",
};

export function buttonClass(variant: Variant = "primary", size: Size = "md", className?: string) {
  return cn(base, variants[variant], sizes[size], className);
}

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: Size;
  loading?: boolean;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = "primary", size = "md", loading, className, children, disabled, type = "button", ...rest },
  ref,
) {
  return (
    <button ref={ref} type={type} className={buttonClass(variant, size, className)} disabled={disabled || loading} {...rest}>
      {loading ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null}
      {children}
    </button>
  );
});

export function ButtonLink({
  variant = "primary",
  size = "md",
  className,
  ...rest
}: ComponentProps<typeof Link> & { variant?: Variant; size?: Size }) {
  return <Link className={buttonClass(variant, size, className)} {...rest} />;
}
