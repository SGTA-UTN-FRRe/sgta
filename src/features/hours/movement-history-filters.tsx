import type { SafeHourCycle, SafeHourMovementFilterOptions } from "./hour-service";
import { MAX_HISTORY_SEARCH_LENGTH } from "./hour-history-limits";
import { FilterBar, type SelectFilter } from "@/shared/components/filter-bar";
import { activePeriodLabel, activityKindLabels, directionLabels, formatClosedPeriodLabel, reversalLabels, type DirectionFilter, type HistoryFilterValues, type ReversalFilter, type SourceFilter } from "./movement-history-utils";

interface HistoryFiltersProps {
  closedCycles: Pick<SafeHourCycle, "id" | "name">[];
  options: SafeHourMovementFilterOptions;
  filters: HistoryFilterValues;
  resultCount?: number;
  hasActiveFilters: boolean;
  disabled: boolean;
  onCycleChange: (value: string) => void;
  onChange: (change: Partial<HistoryFilterValues>) => void;
  onClear: () => void;
}

export function HistoryFilters(props: HistoryFiltersProps) {
  const { closedCycles, options: { categories, tutors }, onChange } = props;
  const { cycleId, categoryId, tutorId, direction, source, reversal, search } = props.filters;
  const filters: SelectFilter[] = [
    {
      id: "movement-history-cycle", label: "Período", value: cycleId,
      options: [
        { value: "", label: activePeriodLabel },
        ...closedCycles.map((cycle) => ({ value: cycle.id, label: formatClosedPeriodLabel(cycle.name) })),
      ],
      onChange: props.onCycleChange,
    },
    {
      id: "movement-history-tutor", label: "Tutor", value: tutorId,
      options: [
        { value: "", label: "Todos los tutores" },
        ...(tutorId && !tutors.some((tutor) => tutor.id === tutorId) ? [{ value: tutorId, label: "Tutor seleccionado" }] : []),
        ...tutors.map((tutor) => ({ value: tutor.id, label: tutor.formalName })),
      ], onChange: (value) => onChange({ tutorId: value }),
    },
    {
      id: "movement-history-category", label: "Categoría", value: categoryId,
      options: [{ value: "", label: "Todas las categorías" }, ...categories.map((category) => ({ value: category.id, label: category.name }))],
      onChange: (value) => onChange({ categoryId: value }),
    },
    {
      id: "movement-history-direction", label: "Dirección", value: direction === "ALL" ? "" : direction,
      options: [{ value: "", label: "Todas" }, ...Object.entries(directionLabels).map(([value, label]) => ({ value, label }))],
      onChange: (value) => onChange({ direction: (value || "ALL") as DirectionFilter }),
    },
    {
      id: "movement-history-source", label: "Origen", value: source === "ALL" ? "" : source,
      options: [{ value: "", label: "Todos los orígenes" }, { value: "MANUAL", label: "Carga manual" }, ...Object.entries(activityKindLabels).map(([value, label]) => ({ value, label }))],
      onChange: (value) => onChange({ source: (value || "ALL") as SourceFilter }),
    },
    {
      id: "movement-history-reversal", label: "Estado", value: reversal === "ALL" ? "" : reversal,
      options: [{ value: "", label: "Todos los estados" }, ...Object.entries(reversalLabels).map(([value, label]) => ({ value, label }))],
      onChange: (value) => onChange({ reversal: (value || "ALL") as ReversalFilter }),
    },
  ];
  return <FilterBar
    search={{ id: "movement-history-search", label: "Buscar", placeholder: "Buscar tutor, categoría o nota", value: search, maxLength: MAX_HISTORY_SEARCH_LENGTH, onChange: (value) => onChange({ search: value }) }}
    filters={filters.map((filter) => ({ ...filter, disabled: props.disabled }))} resultCount={props.resultCount} hasActiveFilters={props.hasActiveFilters} onClear={props.onClear}
  />;
}
