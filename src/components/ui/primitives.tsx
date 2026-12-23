import * as React from "react";
import { cn } from "@/lib/utils";

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: "primary" | "teal" | "outline" | "ghost" | "danger";
  size?: "sm" | "md" | "lg";
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant = "primary", size = "md", type = "button", ...props }, ref) => {
    const variants: Record<NonNullable<ButtonProps["variant"]>, string> = {
      primary:
        "bg-[#0A2540] text-white hover:bg-[#0A2540]/90 focus-visible:ring-[#14B39A]",
      teal: "bg-[#14B39A] text-white hover:bg-[#119a84] focus-visible:ring-[#14B39A]",
      outline:
        "border border-[#C9D3DF] bg-white text-[#0A2540] hover:bg-[#F4F6F9] focus-visible:ring-[#14B39A]",
      ghost: "text-[#5A6B80] hover:bg-[#F4F6F9] hover:text-[#0A2540]",
      danger: "bg-red-600 text-white hover:bg-red-700 focus-visible:ring-red-500"
    };
    const sizes: Record<NonNullable<ButtonProps["size"]>, string> = {
      sm: "h-8 px-3 text-xs",
      md: "h-9 px-4 text-sm",
      lg: "h-10 px-5 text-sm"
    };
    return (
      <button
        ref={ref}
        type={type}
        className={cn(
          "inline-flex items-center justify-center gap-2 rounded-md font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 disabled:pointer-events-none disabled:opacity-50",
          variants[variant],
          sizes[size],
          className
        )}
        {...props}
      />
    );
  }
);
Button.displayName = "Button";

export const Input = React.forwardRef<
  HTMLInputElement,
  React.InputHTMLAttributes<HTMLInputElement>
>(({ className, ...props }, ref) => (
  <input
    ref={ref}
    className={cn(
      "flex h-9 w-full rounded-md border border-[#C9D3DF] bg-white px-3 py-1.5 text-sm text-[#0A2540] placeholder:text-[#5A6B80]/65 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#14B39A] disabled:cursor-not-allowed disabled:bg-[#F4F6F9]",
      className
    )}
    {...props}
  />
));
Input.displayName = "Input";

export const SelectNative = React.forwardRef<
  HTMLSelectElement,
  React.SelectHTMLAttributes<HTMLSelectElement>
>(({ className, ...props }, ref) => (
  <select
    ref={ref}
    className={cn(
      "flex h-9 w-full rounded-md border border-[#C9D3DF] bg-white px-3 py-1.5 text-sm text-[#0A2540] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#14B39A] disabled:bg-[#F4F6F9]",
      className
    )}
    {...props}
  />
));
SelectNative.displayName = "SelectNative";

export const Textarea = React.forwardRef<
  HTMLTextAreaElement,
  React.TextareaHTMLAttributes<HTMLTextAreaElement>
>(({ className, ...props }, ref) => (
  <textarea
    ref={ref}
    className={cn(
      "flex min-h-[72px] w-full rounded-md border border-[#C9D3DF] bg-white px-3 py-2 text-sm text-[#0A2540] placeholder:text-[#5A6B80]/65 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#14B39A]",
      className
    )}
    {...props}
  />
));
Textarea.displayName = "Textarea";

export function Label({
  className,
  ...props
}: React.LabelHTMLAttributes<HTMLLabelElement>) {
  return (
    <label
      className={cn("block text-xs font-semibold text-[#0A2540] mb-1", className)}
      {...props}
    />
  );
}

export function Card({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn(
        "rounded-lg border border-[#C9D3DF] bg-white text-[#0A2540]",
        className
      )}
      {...props}
    />
  );
}

export function StatusBadge({ status }: { status: string }) {
  const styles: Record<string, string> = {
    DRAFT: "bg-slate-100 text-slate-700 border-slate-300",
    ISSUED: "bg-sky-50 text-sky-800 border-sky-200",
    SENT: "bg-indigo-50 text-indigo-800 border-indigo-200",
    PARTLY_PAID: "bg-amber-50 text-amber-800 border-amber-200",
    PAID: "bg-emerald-50 text-emerald-800 border-emerald-200",
    OVERDUE: "bg-red-50 text-red-800 border-red-200",
    CANCELLED: "bg-zinc-100 text-zinc-500 border-zinc-300 line-through",
    GENERATED: "bg-emerald-50 text-emerald-800 border-emerald-200",
    CONVERTED: "bg-teal-50 text-teal-800 border-teal-200"
  };

  return (
    <span
      className={cn(
        "inline-flex items-center rounded border px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide",
        styles[status] || "bg-slate-100 text-slate-700 border-slate-300"
      )}
    >
      {status.replace(/_/g, " ")}
    </span>
  );
}
