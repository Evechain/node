import type { ButtonHTMLAttributes } from "react";
import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-xl text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-blue-100 disabled:pointer-events-none disabled:opacity-50",
  {
    variants: {
      variant: {
        primary: "bg-blue-700 text-white shadow-sm hover:bg-blue-800",
        secondary: "border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 hover:text-slate-950",
        outline: "border border-slate-300 bg-transparent text-slate-700 hover:border-slate-400 hover:bg-slate-50",
        ghost: "text-slate-600 hover:bg-slate-100 hover:text-slate-950",
        danger: "bg-rose-600 text-white hover:bg-rose-700"
      },
      size: {
        default: "min-h-11 px-5 py-2.5",
        sm: "min-h-9 rounded-lg px-3.5 text-xs",
        lg: "min-h-12 px-6",
        icon: "size-10 p-0"
      }
    },
    defaultVariants: { variant: "primary", size: "default" }
  }
);

type ButtonProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, "size"> &
  VariantProps<typeof buttonVariants> & {
    asChild?: boolean;
  };

export function Button({ className, variant, size, asChild=false, ...props }: ButtonProps) {
  const classes=cn(buttonVariants({variant,size}),className);
  if(asChild) return <Slot className={classes} {...props}/>;
  return <button className={classes} {...props}/>;
}

export { buttonVariants };
