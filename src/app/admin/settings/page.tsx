import { requireRole } from "@/auth/authorization";
import { getDatabase } from "@/db/client";
import {
  getCurrentAdministrativeCycle,
  listAdministrativeCycles,
  type SafeAdministrativeCycle,
} from "@/features/cycles/cycle-service";
import { SettingsScreen } from "@/features/settings/settings-screen";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export default async function AdminSettingsPage() {
  await requireRole("ADMIN");

  let currentCycle: SafeAdministrativeCycle | null = null;
  let cycles: SafeAdministrativeCycle[] = [];
  let initialErrorMessage: string | undefined;

  try {
    const database = getDatabase();
    [currentCycle, cycles] = await Promise.all([
      getCurrentAdministrativeCycle(database),
      listAdministrativeCycles(database),
    ]);
  } catch {
    initialErrorMessage = "No se pudo cargar la configuración.";
  }

  return (
    <SettingsScreen
      currentCycle={currentCycle}
      cycles={cycles}
      initialErrorMessage={initialErrorMessage}
      initialState={initialErrorMessage === undefined ? undefined : "error"}
    />
  );
}
