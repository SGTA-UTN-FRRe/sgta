import type { HTMLAttributes, ReactNode } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow,
} from "@/components/ui/table";
import { SystemState } from "./system-state";
import { cn } from "@/shared/utils";

export interface DataColumn<T> {
  id: string;
  header: string;
  cell: (row: T) => ReactNode;
  numeric?: boolean;
  /** Responsive visibility for secondary comparison columns. */
  className?: string;
  compactClassName?: string;
}
export interface DataTableProps<T> {
  label: string;
  rows: readonly T[];
  identityColumn: DataColumn<T>;
  columns: readonly DataColumn<T>[];
  getRowKey: (row: T) => string;
  /** Stable anchors and record metadata for each responsive representation. */
  getRowProps?: (row: T, layout: "table" | "list") => HTMLAttributes<HTMLElement>;
  rowActions?: (row: T) => ReactNode;
  stickyHeader?: boolean;
  loading?: boolean;
  /** Announced name of the loading skeleton. */
  loadingLabel?: string;
  empty?: ReactNode;
  error?: ReactNode;
}

const skeletonRows = [1, 2, 3, 4];

/** One row model drives both the comparison table and the Compact priority list. */
export function DataTable<T>({
  label, rows, identityColumn, columns, getRowKey, getRowProps, rowActions,
  stickyHeader = false, loading = false, loadingLabel = "Cargando registros", empty, error,
}: DataTableProps<T>) {
  const allColumns = [identityColumn, ...columns];
  const headerRow = (
    <TableRow className="hover:bg-transparent">
      {allColumns.map((column) => (
        <TableHead key={column.id} scope="col" className={cn("text-muted-foreground", column.numeric && "text-right tabular-nums", column.className)}>
          {column.header}
        </TableHead>
      ))}
      {rowActions && <TableHead scope="col" className="text-right text-muted-foreground">Acciones</TableHead>}
    </TableRow>
  );
  if (loading) {
    return (
      <div role="status" aria-label={loadingLabel} aria-busy="true">
        <span className="sr-only">{loadingLabel}</span>
        <div aria-hidden="true">
          <div className="hidden md:block">
            <Table>
              <TableHeader>{headerRow}</TableHeader>
              <TableBody>
                {skeletonRows.map((row) => (
                  <TableRow key={row} className="h-row hover:bg-transparent">
                    {allColumns.map((column) => (
                      <TableCell key={column.id} className={column.className}>
                        <Skeleton className={cn("h-4 w-3/4", column.numeric && "ml-auto")} />
                      </TableCell>
                    ))}
                    {rowActions && <TableCell><Skeleton className="ml-auto h-4 w-3/4" /></TableCell>}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          <ul className="divide-y divide-border md:hidden">
            {skeletonRows.map((row) => (
              <li key={row} className="space-y-3 py-3">
                <Skeleton className="h-5 w-1/2" />
                <dl className="grid grid-cols-2 gap-x-3 gap-y-2 text-sm">
                  {columns.map((column) => (
                    <div key={column.id} className={cn("min-w-0 space-y-1", column.compactClassName)}>
                      <dt className="text-xs text-muted-foreground">{column.header}</dt>
                      <dd><Skeleton className="h-4 w-3/4" /></dd>
                    </div>
                  ))}
                </dl>
              </li>
            ))}
          </ul>
        </div>
      </div>
    );
  }
  if (error) return <>{error}</>;
  if (!rows.length) return <>{empty ?? <SystemState variant="empty" title="Sin resultados" description="No hay registros para mostrar." />}</>;
  return (
    <div data-slot="data-table">
      <div className={cn("hidden md:block", stickyHeader && "[&_[data-slot=table-container]]:max-h-96 [&_[data-slot=table-container]]:overflow-y-auto")}>
        <Table>
          <TableCaption className="sr-only">{label}</TableCaption>
          <TableHeader className={stickyHeader ? "sticky top-0 z-sticky bg-card" : undefined}>
            {headerRow}
          </TableHeader>
          <TableBody>
            {rows.map((row) => (
              <TableRow {...getRowProps?.(row, "table")} key={getRowKey(row)} className="h-row hover:bg-transparent">
                <TableHead scope="row" className="whitespace-normal font-semibold">{identityColumn.cell(row)}</TableHead>
                {columns.map((column) => (
                  <TableCell key={column.id} className={cn("py-0 whitespace-normal", column.numeric && "text-right tabular-nums", column.className)}>
                    {column.cell(row)}
                  </TableCell>
                ))}
                {rowActions && (
                  <TableCell className="py-0">
                    <div className="flex flex-wrap items-center justify-end gap-2">{rowActions(row)}</div>
                  </TableCell>
                )}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      <ul aria-label={label} className="divide-y divide-border md:hidden">
        {rows.map((row) => (
          <li {...getRowProps?.(row, "list")} key={getRowKey(row)} className="space-y-3 py-3">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0 flex-1 text-sm font-semibold">{identityColumn.cell(row)}</div>
              {rowActions && <div className="flex shrink-0 flex-wrap justify-end gap-2">{rowActions(row)}</div>}
            </div>
            <dl className="grid grid-cols-2 gap-x-3 gap-y-2 text-sm">
              {columns.map((column) => (
                <div key={column.id} className={cn("min-w-0 space-y-1", column.compactClassName)}>
                  <dt className="text-xs text-muted-foreground">{column.header}</dt>
                  <dd className={cn(column.numeric && "tabular-nums")}>{column.cell(row)}</dd>
                </div>
              ))}
            </dl>
          </li>
        ))}
      </ul>
    </div>
  );
}
