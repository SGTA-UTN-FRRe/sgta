import {
  CatalogRequestError,
  nextReferenceStatus,
  requestCatalogItem,
  requestCatalogJson,
  sortByName,
} from "@/shared/reference-catalog";
import type { SafeHourCategory } from "./hour-service";
import type { ActivityKind } from "./hours-screen-utils";

const categoriesPath = "/api/admin/settings/hour-categories";

export const hourCategoryMessages: Record<string, string> = {
  duplicate_category_name: "Ya existe una categoría de horas con ese nombre.",
  invalid_activity_kind: "Seleccionar un origen de actividad válido para la categoría.",
  category_not_found: "No se encontró la categoría solicitada.",
};

export async function loadHourCategories() {
  const { categories } = await requestCatalogJson<{ categories: SafeHourCategory[] }>(
    `${categoriesPath}?status=ALL`,
  );
  return sortByName(categories);
}

export async function saveHourCategory(
  id: string | null,
  values: { name: string; activityKind: ActivityKind | null },
) {
  try {
    return await requestCatalogItem<SafeHourCategory>(
      id === null ? categoriesPath : `${categoriesPath}/${encodeURIComponent(id)}`,
      "category",
      { body: JSON.stringify(values), method: id === null ? "POST" : "PATCH" },
    );
  } catch (error) {
    if (
      error instanceof CatalogRequestError &&
      error.code === "invalid_request" &&
      error.issuePaths.includes("activityKind")
    ) {
      throw new CatalogRequestError("invalid_activity_kind");
    }
    throw error;
  }
}

export function toggleHourCategoryStatus(category: SafeHourCategory) {
  return requestCatalogItem<SafeHourCategory>(
    `${categoriesPath}/${encodeURIComponent(category.id)}/status`,
    "category",
    { body: JSON.stringify({ status: nextReferenceStatus(category.status) }), method: "PATCH" },
  );
}
