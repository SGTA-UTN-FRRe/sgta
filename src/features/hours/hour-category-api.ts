import {
  nextReferenceStatus,
  requestCatalogItem,
  requestCatalogJson,
  sortByName,
} from "@/shared/reference-catalog";
import type { SafeHourCategory } from "./hour-service";

const categoriesPath = "/api/admin/settings/hour-categories";

export const hourCategoryMessages: Record<string, string> = {
  duplicate_category_name: "Ya existe una categoría de horas con ese nombre.",
  category_not_found: "No se encontró la categoría solicitada.",
};

export async function loadHourCategories() {
  const { categories } = await requestCatalogJson<{ categories: SafeHourCategory[] }>(
    `${categoriesPath}?status=ALL`,
  );
  return sortByName(categories);
}

export function saveHourCategory(id: string | null, name: string) {
  return requestCatalogItem<SafeHourCategory>(
    id === null ? categoriesPath : `${categoriesPath}/${encodeURIComponent(id)}`,
    "category",
    { body: JSON.stringify({ name }), method: id === null ? "POST" : "PATCH" },
  );
}

export function toggleHourCategoryStatus(category: SafeHourCategory) {
  return requestCatalogItem<SafeHourCategory>(
    `${categoriesPath}/${encodeURIComponent(category.id)}/status`,
    "category",
    { body: JSON.stringify({ status: nextReferenceStatus(category.status) }), method: "PATCH" },
  );
}
