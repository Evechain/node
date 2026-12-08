import type { HTMLAttributes } from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const badgeVariants = cva("inline-flex w-fit items-center gap-1.5 rounded-full px-2.5 py-1 text-[10px] font-bold tracking-wide", {
  variants: {
    tone: {
      neutral: "bg-slate-100 text-slate-600",
      blue: "bg-blue-50 text-blue-700",
      success: "bg-emerald-50 text-emerald-700",
      warning: "bg-amber-50 text-amber-800",
      danger: "bg-rose-50 text-rose-700"
    }
  },
  defaultVariants: { tone: "neutral" }
});

type BadgeProps = HTMLAttributes<HTMLSpanElement> & VariantProps<typeof badgeVariants>;

export function Badge({ className, tone, children, ...props }: BadgeProps) {
  return <span className={cn(badgeVariants({ tone }), className)} {...props}>{children}</span>;
}
