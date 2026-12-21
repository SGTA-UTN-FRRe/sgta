import { getServerNow } from "@/config/clock";
import { getArgentinaBusinessDate } from "@/shared/argentina-business-time";

export function resolveDefaultOperationalDate(now = getServerNow()) {
  return getArgentinaBusinessDate(now);
}
