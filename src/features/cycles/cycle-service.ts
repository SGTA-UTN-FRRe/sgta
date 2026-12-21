import { desc } from "drizzle-orm";

import type { Database } from "@/db/client-core";
import "server-only";

import {
  administrativeCycle,
  type AdministrativeCycleStatus,
} from "@/db/schema";

export type SafeAdministrativeCycle = {
  id: string;
  name: string;
  startDate: string;
  endDate: string;
  status: AdministrativeCycleStatus;
  createdAt: string;
  updatedAt: string;
};

type CycleRecord = {
  id: string;
  name: string;
  startDate: string;
  endDate: string;
  status: AdministrativeCycleStatus;
  createdAt: Date;
  updatedAt: Date;
};

const cycleSelection = {
  id: administrativeCycle.id,
  name: administrativeCycle.name,
  startDate: administrativeCycle.startDate,
  endDate: administrativeCycle.endDate,
  status: administrativeCycle.status,
  createdAt: administrativeCycle.createdAt,
  updatedAt: administrativeCycle.updatedAt,
};

function toSafeAdministrativeCycle(
  record: CycleRecord,
): SafeAdministrativeCycle {
  return {
    id: record.id,
    name: record.name,
    startDate: record.startDate,
    endDate: record.endDate,
    status: record.status,
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  };
}

export async function listAdministrativeCycles(
  db: Database,
): Promise<SafeAdministrativeCycle[]> {
  const records = await db
    .select(cycleSelection)
    .from(administrativeCycle)
    .orderBy(desc(administrativeCycle.startDate), desc(administrativeCycle.createdAt));

  return records.map(toSafeAdministrativeCycle);
}
