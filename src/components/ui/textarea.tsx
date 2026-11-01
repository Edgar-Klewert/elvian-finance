import * as React from "react";
import { cn } from "@/lib/utils";

export const Textarea = React.forwardRef<HTMLTextAreaElement, React.TextareaHTMLAttributes<HTMLTextAreaElement>>(({ className, ...props }, ref) => (
  <textarea
    ref={ref}
    className={cn("min-h-20 w-full rounded-md border border-border bg-surface px-3 py-2 text-[15px] placeholder:text-muted/70 focus-visible:outline-2 focus-visible:outline-ring", className)}
    {...props}
  />
));
Textarea.displayName = "Textarea";
