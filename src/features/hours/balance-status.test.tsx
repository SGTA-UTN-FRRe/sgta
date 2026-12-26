import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { BalanceStatus } from "./balance-status";

describe("BalanceStatus", () => {
  it.each([
    [-75, "owes", "−1 h 15 min", "Debe horas", "danger"],
    [75, "inFavor", "+1 h 15 min", "A favor", "success"],
    [0, "settled", "0 min", "Sin deuda registrada", "neutral"],
  ] as const)("explains %i minutes with a sign and a text state", (signedBalanceMinutes, state, duration, label, variant) => {
    render(<BalanceStatus balance={{ signedBalanceMinutes, state }} />);
    expect(screen.getByText(duration)).toBeInTheDocument();
    expect(screen.getByText(label).closest('[data-slot="status-badge"]')).toHaveAttribute("data-variant", variant);
  });
});
