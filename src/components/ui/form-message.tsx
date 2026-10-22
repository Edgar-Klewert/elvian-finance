import { cn } from "@/lib/utils";

export function FormMessage({ tone, children }: { tone: "error" | "success"; children: React.ReactNode }) {
  return (
    <p
      role={tone === "error" ? "alert" : "status"}
      className={cn(
        "rounded-md border px-3 py-2 text-sm",
        tone === "error" ? "border-negative/40 bg-negative/10 text-negative" : "border-positive/40 bg-positive/10 text-positive",
      )}
    >
      {children}
    </p>
  );
}
