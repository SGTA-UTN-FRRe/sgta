import { Clock3, Diff } from "lucide-react";

import { Button } from "@/components/ui/button";
import { TutorProfileLink } from "@/features/tutors/tutor-profile-link";
import { DataTable } from "@/shared/components/data-table";
import { formatDuration } from "@/shared/format-duration";

import { BalanceStatusBadge, BalanceValue } from "./balance-status";
import type { SafeHourWorkspaceBalance } from "./hour-service";

export type OpenBalanceAction = (balance: SafeHourWorkspaceBalance, trigger: HTMLElement) => void;

function BalanceIdentity({ balance }: { balance: SafeHourWorkspaceBalance }) {
  return (
    <div className="min-w-0">
      <TutorProfileLink className="font-semibold text-foreground" name={balance.tutor.formalName} />
      <p className="mt-1 text-xs font-normal text-muted-foreground">
        {balance.tutor.careerName}
      </p>
    </div>
  );
}

/** Plain text on purpose: the comparison is information, not a result. */
function WeeklyLoad({ load: { plannedMinutes, requiredMinutes } }: { load: SafeHourWorkspaceBalance["weeklyLoad"] }) {
  if (plannedMinutes === null) return "No disponible";
  const planned = <span className="whitespace-nowrap">{formatDuration(plannedMinutes)}</span>;
  if (requiredMinutes !== null) {
    return <>{planned} de <span className="whitespace-nowrap">{formatDuration(requiredMinutes)}</span></>;
  }

  return <>
    <p>{planned}</p>
    <p className="text-xs text-muted-foreground">Sin obligación cargada</p>
  </>;
}

export function BalanceList({
  balances,
  loading = false,
  onAdjust,
  onHistory,
}: {
  balances: SafeHourWorkspaceBalance[];
  loading?: boolean;
  onAdjust: OpenBalanceAction;
  onHistory: OpenBalanceAction;
}) {
  return (
    <div className="mt-4 rounded-xl bg-card p-3 shadow-xs md:p-4">
      <DataTable
        columns={[
          {
            id: "balance",
            header: "Saldo",
            numeric: true,
            cell: (balance) => <BalanceValue balance={balance} className="text-lg" />,
          },
          {
            id: "status",
            header: "Estado",
            compactClassName: "col-span-2",
            cell: (balance) => <BalanceStatusBadge balance={balance} />,
          },
          {
            id: "week",
            header: "Semana",
            compactClassName: "col-span-2",
            cell: (balance) => <div className="tabular-nums"><WeeklyLoad load={balance.weeklyLoad} /></div>,
          },
        ]}
        getRowKey={(balance) => balance.tutor.id}
        identityColumn={{
          id: "tutor",
          header: "Tutor",
          cell: (balance) => <BalanceIdentity balance={balance} />,
        }}
        label="Saldos de horas"
        loading={loading}
        loadingLabel="Cargando saldos"
        rowActions={(balance) => (
          <div className="flex flex-col items-end gap-2 md:max-xl:py-2 xl:flex-row xl:items-center xl:justify-end">
            <Button
              aria-haspopup="dialog"
              aria-label={`Ajustar horas de ${balance.tutor.formalName}`}
              onClick={(event) => onAdjust(balance, event.currentTarget)}
              size="sm"
              type="button"
              variant="outline"
            >
              <Diff aria-hidden="true" />
              Ajustar
            </Button>
            <Button
              aria-haspopup="dialog"
              aria-label={`Ver movimientos de ${balance.tutor.formalName}`}
              onClick={(event) => onHistory(balance, event.currentTarget)}
              size="sm"
              type="button"
              variant="outline"
            >
              <Clock3 aria-hidden="true" />
              <span className="md:max-xl:hidden">Ver movimientos</span>
            </Button>
          </div>
        )}
        rows={balances}
      />
    </div>
  );
}
