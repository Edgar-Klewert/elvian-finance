import { cn } from "@/lib/utils";
import { INVOICE_STATUS_LABEL, type InvoiceStatus } from "../domain/cycle";

const STYLE: Record<InvoiceStatus, string> = {
  OPEN: "bg-chart-income/15 text-chart-income",
  CLOSED: "bg-brass-soft text-brass",
  PAID: "bg-positive/10 text-positive",
  OVERDUE: "bg-negative/10 text-negative",
  EMPTY: "bg-surface-2 text-muted",
};

/** Status da fatura: texto sempre presente (não só cor). */
export function InvoiceStatusPill({ status, className }: { status: InvoiceStatus; className?: string }) {
  return <span className={cn("inline-flex items-center rounded-sm px-1.5 py-0.5 text-xs font-medium", STYLE[status], className)}>{INVOICE_STATUS_LABEL[status]}</span>;
}
