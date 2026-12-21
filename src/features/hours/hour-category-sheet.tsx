"use client";

import type { RefObject } from "react";
import { ReferenceCatalogPanel, ReferenceCatalogSheet } from "@/shared/components/reference-catalog-sheet";
import { useReferenceCatalog } from "@/shared/reference-catalog";
import { hourCategoryMessages, loadHourCategories } from "./hour-category-api";
import { HourCategoryCatalogSection } from "./hour-category-catalog-section";
import type { SafeHourCategory } from "./hour-service";

function HourCategoryCatalogContent({ onChange }: { onChange?: (categories: SafeHourCategory[]) => void }) {
  const catalog = useReferenceCatalog({ load: loadHourCategories, messages: hourCategoryMessages, onChange });

  return (
    <ReferenceCatalogPanel
      activeCount={catalog.data === null ? null : catalog.data.filter((category) => category.status === "ACTIVE").length}
      catalog={catalog}
      description="Configurar las categorías disponibles para registrar movimientos de horas. Las categorías inactivas se conservan para consultar el historial."
      title="Categorías de horas"
    >
      {(categories) => <HourCategoryCatalogSection catalog={catalog} categories={categories} />}
    </ReferenceCatalogPanel>
  );
}

export function HourCategorySheet({
  onChange,
  ...sheet
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  returnFocusRef: RefObject<HTMLElement | null>;
  /** Receives the updated catalog after every successful mutation. */
  onChange?: (categories: SafeHourCategory[]) => void;
}) {
  return (
    <ReferenceCatalogSheet {...sheet}>
      <HourCategoryCatalogContent onChange={onChange} />
    </ReferenceCatalogSheet>
  );
}
