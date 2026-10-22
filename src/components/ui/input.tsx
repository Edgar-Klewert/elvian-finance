import * as React from "react";
import { cn } from "@/lib/utils";

export const Input = React.forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(({ className, ...props }, ref) => (
  <input
    ref={ref}
    className={cn(
      "h-10 w-full rounded-md border border-border bg-surface px-3 text-[15px] placeholder:text-muted/70 focus-visible:outline-2 focus-visible:outline-ring aria-[invalid=true]:border-negative",
      className,
    )}
    {...props}
  />
));
Input.displayName = "Input";
