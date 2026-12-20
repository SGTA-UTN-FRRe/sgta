import {
  EnvironmentValidationError,
  getDatabaseUrl,
  parseServerEnv,
} from "./env";

describe("server environment configuration", () => {
  it("allows the public shell to run in development without secrets", () => {
    expect(parseServerEnv({ NODE_ENV: "development" })).toEqual({
      NODE_ENV: "development",
    });
  });

  it("requires the production server configuration", () => {
    expect(() => parseServerEnv({ NODE_ENV: "production" })).toThrow(
      EnvironmentValidationError,
    );

    try {
      parseServerEnv({ NODE_ENV: "production" });
    } catch (error) {
      expect(error).toBeInstanceOf(EnvironmentValidationError);
      expect((error as EnvironmentValidationError).message).toContain(
        "DATABASE_URL",
      );
      expect((error as EnvironmentValidationError).message).toContain(
        "BETTER_AUTH_SECRET",
      );
    }
  });

  it("validates production values without exposing their contents", () => {
    const env = parseServerEnv({
      NODE_ENV: "production",
      DATABASE_URL: "postgresql://db.example.test:5432/sgta",
      BETTER_AUTH_URL: "https://sgta.example.test",
      BETTER_AUTH_SECRET: "a".repeat(32),
      GOOGLE_CLIENT_ID: "client-id",
      GOOGLE_CLIENT_SECRET: "client-secret",
      GOOGLE_HOSTED_DOMAIN: "example.test",
    });

    expect(env.BETTER_AUTH_SECRET).toBe("a".repeat(32));
    expect(env.GOOGLE_HOSTED_DOMAIN).toBe("example.test");
  });

  it("rejects incomplete Google credentials", () => {
    expect(() =>
      parseServerEnv({
        NODE_ENV: "development",
        GOOGLE_CLIENT_ID: "client-id",
      }),
    ).toThrow("must be provided together");
  });

  it("reports malformed URLs through the environment error", () => {
    expect(() =>
      parseServerEnv({
        NODE_ENV: "development",
        BETTER_AUTH_URL: "not-a-url",
      }),
    ).toThrow(EnvironmentValidationError);
  });

  it("keeps the test database target explicit", () => {
    const env = parseServerEnv({
      NODE_ENV: "test",
      TEST_DATABASE_URL: "postgres://test.example.test:5432/sgta_test",
    });

    expect(getDatabaseUrl("test", env)).toBe(
      "postgres://test.example.test:5432/sgta_test",
    );
    expect(() => getDatabaseUrl("application", env)).toThrow("DATABASE_URL");
  });

  it("accepts an offset-qualified E2E instant only in test or E2E mode", () => {
    const fixedNow = "2026-12-01T18:00:00+03:00";

    expect(
      parseServerEnv({ NODE_ENV: "test", SGTA_E2E_NOW: fixedNow }).SGTA_E2E_NOW,
    ).toBe(fixedNow);
    expect(
      parseServerEnv({
        NODE_ENV: "development",
        BETTER_AUTH_URL: "http://localhost:3000",
        SGTA_E2E_MODE: "true",
        SGTA_E2E_NOW: fixedNow,
      }).SGTA_E2E_NOW,
    ).toBe(fixedNow);
  });

  it.each([
    "http://localhost:3000",
    "http://127.0.0.1:3000",
    "http://[::1]:3000",
  ])("accepts E2E mode on the loopback origin %s", (url) => {
    expect(
      parseServerEnv({
        NODE_ENV: "development",
        BETTER_AUTH_URL: url,
        SGTA_E2E_MODE: "true",
      }).SGTA_E2E_MODE,
    ).toBe("true");
  });

  it.each(["development", "test", "production"] as const)(
    "rejects E2E mode without a loopback origin when NODE_ENV is %s",
    (nodeEnv) => {
      for (const url of [
        undefined,
        "",
        "not-a-url",
        "https://sgta.example.test",
        "http://localhost.example.test",
        "http://127.0.0.1.example.test",
        "http://localhost@example.test",
        "http://example.test/localhost",
        "http://0.0.0.0:3000",
        "http://[::2]:3000",
      ]) {
        expect(
          () =>
            parseServerEnv({
              NODE_ENV: nodeEnv,
              DATABASE_URL: "postgresql://db.example.test:5432/sgta",
              BETTER_AUTH_URL: url,
              BETTER_AUTH_SECRET: "a".repeat(32),
              GOOGLE_CLIENT_ID: "client-id",
              GOOGLE_CLIENT_SECRET: "client-secret",
              SGTA_E2E_MODE: "true",
            }),
          String(url),
        ).toThrow(/BETTER_AUTH_URL: (requires a loopback|must be a valid URL)/);
      }
    },
  );

  it("rejects an invalid or unauthorized E2E instant and treats empty as absent", () => {
    const fixedNow = "2026-12-01T15:00:00.000Z";

    expect(() =>
      parseServerEnv({ NODE_ENV: "development", SGTA_E2E_NOW: fixedNow }),
    ).toThrow("requires NODE_ENV=test or SGTA_E2E_MODE=true");
    expect(() =>
      parseServerEnv({ NODE_ENV: "test", SGTA_E2E_NOW: "tomorrow" }),
    ).toThrow(EnvironmentValidationError);
    expect(
      parseServerEnv({ NODE_ENV: "development", SGTA_E2E_NOW: "" })
        .SGTA_E2E_NOW,
    ).toBeUndefined();
  });
});
