import { afterEach, describe, expect, it, vi } from "vitest";

import { createDatabaseHandle, type DatabaseHandle } from "./client-core";

const TEST_CONNECTION_STRING = "postgresql://user:pass@localhost:5432/sgta_test";

describe("createDatabaseHandle", () => {
  const handles: DatabaseHandle[] = [];

  afterEach(async () => {
    await Promise.all(handles.splice(0).map((handle) => handle.close()));
  });

  function trackHandle(handle: DatabaseHandle) {
    handles.push(handle);
    return handle;
  }

  it("applies default pool size and wait timeouts when unspecified", () => {
    const handle = trackHandle(
      createDatabaseHandle({ connectionString: TEST_CONNECTION_STRING }),
    );

    expect(handle.pool.options.max).toBe(10);
    expect(handle.pool.options.idleTimeoutMillis).toBe(10_000);
    expect(handle.pool.options.connectionTimeoutMillis).toBe(10_000);
  });

  it("preserves explicit pool size and timeout overrides", () => {
    const handle = trackHandle(
      createDatabaseHandle({
        connectionString: TEST_CONNECTION_STRING,
        max: 4,
        idleTimeoutMillis: 2_500,
        connectionTimeoutMillis: 5_000,
      }),
    );

    expect(handle.pool.options.max).toBe(4);
    expect(handle.pool.options.idleTimeoutMillis).toBe(2_500);
    expect(handle.pool.options.connectionTimeoutMillis).toBe(5_000);
  });

  it("respects zero as an explicit timeout override", () => {
    const handle = trackHandle(
      createDatabaseHandle({
        connectionString: TEST_CONNECTION_STRING,
        idleTimeoutMillis: 0,
        connectionTimeoutMillis: 0,
      }),
    );

    expect(handle.pool.options.idleTimeoutMillis).toBe(0);
    expect(handle.pool.options.connectionTimeoutMillis).toBe(0);
  });

  it("rejects a blank connection string", () => {
    expect(() =>
      createDatabaseHandle({ connectionString: "   " }),
    ).toThrow("A non-empty PostgreSQL connection string is required.");
  });

  it("closes the underlying pool only once when disposed repeatedly", async () => {
    const handle = trackHandle(
      createDatabaseHandle({ connectionString: TEST_CONNECTION_STRING }),
    );
    const endSpy = vi.spyOn(handle.pool, "end");

    await handle.close();
    await handle.close();

    expect(endSpy).toHaveBeenCalledTimes(1);
    expect(handle.pool.ended).toBe(true);
  });
});
