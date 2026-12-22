// @vitest-environment node
import { readFile } from "node:fs/promises";

import { afterEach, describe, expect, it, vi } from "vitest";

import { CAREER_COLORS } from "@/shared/career-color";

import { CAREER_IMAGE_COLORS, renderScheduleWeekImage } from "./schedule-week-image";
import type { ScheduleWeekImageModel } from "./schedule-week-image-model";

vi.mock("server-only", () => ({}));

afterEach(() => {
  vi.unstubAllGlobals();
});

function buildModel(displayName: string, blockCount = 1): ScheduleWeekImageModel {
  return {
    title: "Horario de Tutorías",
    period: "Semana del 08/03/2027 al 12/03/2027",
    days: [
      {
        heading: "LUN 08/03",
        timeRanges: [
          {
            time: "08:00–10:00",
            blocks: Array.from({ length: blockCount }, () => ({
              displayName,
              careerColor: "BLUE" as const,
              detail: "ISI · Virtual",
            })),
          },
        ],
      },
      { heading: "MAR 09/03", timeRanges: [] },
    ],
  };
}

async function render(model: ScheduleWeekImageModel) {
  return Buffer.from(await renderScheduleWeekImage(model));
}

function readPngSize(png: Buffer) {
  expect(png.subarray(1, 4).toString("latin1")).toBe("PNG");
  return { width: png.readUInt32BE(16), height: png.readUInt32BE(20) };
}

function oklchToRgb(lightness: number, chroma: number, hue: number) {
  const a = chroma * Math.cos((hue * Math.PI) / 180);
  const b = chroma * Math.sin((hue * Math.PI) / 180);
  const l = (lightness + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (lightness - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (lightness - 0.0894841775 * a - 1.291485548 * b) ** 3;

  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ].map((linear) => {
    const channel = linear <= 0.0031308 ? 12.92 * linear : 1.055 * linear ** (1 / 2.4) - 0.055;
    return Math.round(Math.min(1, Math.max(0, channel)) * 255);
  });
}

describe("schedule week image", () => {
  it("renders a PNG whose height follows the busiest day, from 900 px", async () => {
    const [short, long] = await Promise.all([render(buildModel("Ana")), render(buildModel("Ana", 20))]);

    expect(readPngSize(short)).toEqual({ width: 1600, height: 900 });
    expect(readPngSize(long).width).toBe(1600);
    expect(readPngSize(long).height).toBeGreaterThan(20 * 78);
  });

  it("renders the same bytes for the same data and different bytes after a change", async () => {
    const [first, second, changed] = await Promise.all([
      render(buildModel("Ana")),
      render(buildModel("Ana")),
      render(buildModel("Beto")),
    ]);

    expect(second.equals(first)).toBe(true);
    expect(changed.equals(first)).toBe(false);
  });

  it("never requests remote fonts or emoji", async () => {
    const fetchSpy = vi.fn().mockRejectedValue(new Error("network access"));
    vi.stubGlobal("fetch", fetchSpy);

    const image = await render(buildModel("Ñandú Łukasz 🎉 安娜 © ẞ Ĉ ŉ ſ"));

    expect(readPngSize(image)).toEqual({ width: 1600, height: 900 });
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it.each(CAREER_COLORS)("keeps %s equal to its design token", async (color) => {
    const styles = await readFile("src/app/globals.css", "utf8");
    const token = `--career-${color.toLowerCase()}`;

    for (const [name, hex] of [
      [token, CAREER_IMAGE_COLORS[color].fill],
      [`${token}-foreground`, CAREER_IMAGE_COLORS[color].text],
    ]) {
      const values = styles.match(new RegExp(`${name}: oklch\\(([\\d.]+) ([\\d.]+) ([\\d.]+)\\)`));
      const expected = oklchToRgb(Number(values?.[1]), Number(values?.[2]), Number(values?.[3]));
      const actual = [1, 3, 5].map((start) => Number.parseInt(hex!.slice(start, start + 2), 16));

      for (const [channel, value] of actual.entries()) {
        expect(Math.abs(value - expected[channel]!), `${name} channel ${channel}`).toBeLessThanOrEqual(1);
      }
    }
  });
});
