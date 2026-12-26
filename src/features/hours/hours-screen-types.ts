import type {
  SafeHourWorkspaceBalance,
  SafeHourCategory,
  SafeHourTutor,
} from "@/features/hours/hour-service";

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
  balances: SafeHourWorkspaceBalance[];
  /** Monday of the compared week, `YYYY-MM-DD`; empty until the balances load. */
  weekStart: string;
  eligibleTutors: SafeHourTutor[];
  categories: SafeHourCategory[];
}
