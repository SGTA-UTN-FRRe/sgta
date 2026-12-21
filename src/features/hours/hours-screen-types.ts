import type {
  SafeHourBalance,
  SafeHourCategory,
  SafeHourMovement,
  SafeHourTutor,
} from "@/features/hours/hour-service";

export type HourMovementOperation = "MOVEMENT" | "RECOVERY";

export type HoursScreenState =
  | "default"
  | "loading"
  | "empty"
  | "search-empty"
  | "error"
  | "success"
  | "required-action";

export type HoursStateDetail = {
  title: string;
  description: string;
  actionLabel?: string;
  actionHref?: string;
  /** The action opens the hour category catalog sheet instead of following `actionHref`. */
  opensCategoryCatalog?: boolean;
};

export interface HoursScreenData {
  description: string;
  searchPlaceholder: string;
  statusFilterLabel: string;
  categoryFilterLabel: string;
  /** Argentina business date of the server instant, `YYYY-MM-DD`. */
  defaultMovementDate: string;
  balances: SafeHourBalance[];
  eligibleTutors: SafeHourTutor[];
  categories: SafeHourCategory[];
  history: SafeHourMovement[];
}
