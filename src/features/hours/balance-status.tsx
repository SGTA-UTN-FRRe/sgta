import { StatusBadge, type StatusBadgeVariant } from "@/shared/components/status-badge";
import { formatDuration } from "@/shared/format-duration";
import type { HourBalanceState } from "@/shared/hour-balance";
import { cn } from "@/shared/utils";

import type { SafeHourBalance } from "./hour-service";

type BalanceLike = Pick<SafeHourBalance, "signedBalanceMinutes" | "state">;

export const balanceStatusLabels: Record<HourBalanceState, string> = {
  inFavor: "A favor",
  settled: "Sin deuda registrada",
  owes: "Debe horas",
};

/** A settled balance never uses a status color. */
const balanceVariants: Record<HourBalanceState, StatusBadgeVariant> = {
  inFavor: "success",
  settled: "neutral",
  owes: "danger",
};

export function BalanceValue({ balance, className }: { balance: BalanceLike; className?: string }) {
  return (
    <span className={cn("whitespace-nowrap font-semibold tabular-nums text-foreground", className)}>
      {formatDuration(balance.signedBalanceMinutes, { signed: true })}
    </span>
  );
}

export function BalanceStatusBadge({ balance }: { balance: BalanceLike }) {
  return <StatusBadge className="whitespace-nowrap" label={balanceStatusLabels[balance.state]} variant={balanceVariants[balance.state]} />;
}

/** BalanceStatus pattern: the signed duration and the state label always appear together. */
export function BalanceStatus({ balance }: { balance: BalanceLike }) {
  return (
    <div className="flex flex-col items-start gap-1">
      <BalanceValue balance={balance} className="font-display text-2xl" />
      <BalanceStatusBadge balance={balance} />
    </div>
  );
}
