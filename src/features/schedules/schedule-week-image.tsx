import "server-only";

import type { CSSProperties } from "react";
import { ImageResponse } from "next/og";

import type { CareerColor } from "@/shared/career-color";

import type {
  ScheduleWeekImageBlock,
  ScheduleWeekImageDay,
  ScheduleWeekImageModel,
} from "./schedule-week-image-model";

const INK = "#233251";
const WHITE = "#ffffff";
const COLUMN_SURFACE = "#eef0f3";

/** sRGB values of the `--career-*` tokens, because the renderer does not accept `oklch()`. */
export const CAREER_IMAGE_COLORS: Record<CareerColor, { fill: string; text: string }> = {
  BLUE: { fill: "#2761f8", text: WHITE },
  EMERALD: { fill: "#1ac281", text: INK },
  VIOLET: { fill: "#872cf8", text: WHITE },
  YELLOW: { fill: "#fbd01f", text: INK },
  CYAN: { fill: "#1ebce6", text: INK },
  MAGENTA: { fill: "#cd1a83", text: WHITE },
  LIME: { fill: "#85d51d", text: INK },
  GRAPHITE: { fill: "#475569", text: WHITE },
};

// Pixels. The image height is the sum of these, so every row has a fixed height.
const IMAGE_WIDTH = 1600;
const MIN_IMAGE_HEIGHT = 900;
const PADDING = 48;
const TITLE_HEIGHT = 60;
const PERIOD_HEIGHT = 40;
const HEADER_GAP = 28;
const COLUMN_GAP = 12;
const COLUMN_PADDING = 10;
const HEADING_HEIGHT = 44;
const TIME_HEIGHT = 40;
const NAME_HEIGHT = 38;
const DETAIL_HEIGHT = 28;
const BLOCK_PADDING_Y = 6;
const BLOCK_PADDING_X = 10;
const BLOCK_GAP = 8;
const BLOCK_HEIGHT = NAME_HEIGHT + DETAIL_HEIGHT + 2 * BLOCK_PADDING_Y;

function getColumnHeight(day: ScheduleWeekImageDay) {
  const rangeHeights = day.timeRanges.map(
    ({ blocks }) => TIME_HEIGHT + blocks.length * (BLOCK_HEIGHT + BLOCK_GAP),
  );

  return (
    2 * COLUMN_PADDING +
    HEADING_HEIGHT +
    (rangeHeights.length === 0 ? TIME_HEIGHT : rangeHeights.reduce((sum, height) => sum + height, 0))
  );
}

function getImageHeight(model: ScheduleWeekImageModel) {
  const contentHeight =
    2 * PADDING +
    TITLE_HEIGHT +
    PERIOD_HEIGHT +
    HEADER_GAP +
    Math.max(...model.days.map(getColumnHeight));

  return Math.max(MIN_IMAGE_HEIGHT, contentHeight);
}

// For any glyph its bundled font lacks, and for emoji, `next/og` sends the text to a public
// font or image service. This keeps the characters that font has.
const UNSUPPORTED_CHARACTERS = /[^ -~ªº·À-ēĖ-īĮ-ķĹ-ľŁ-ňŌōŐ-žẠ-ỹ–—‘’…]+/gu;

// Without breaking spaces a line is one word. The renderer draws at least one letter of the
// word after the cut, which pushes the ellipsis out of the block: `Maximiliano A.`
function toLineText(text: string) {
  return text
    .normalize("NFC")
    .replace(UNSUPPORTED_CHARACTERS, "?")
    .replaceAll(" ", "\u00a0");
}

function TextLine({
  children,
  fontSize,
  height,
  style,
}: {
  children: string;
  fontSize: number;
  height: number;
  style?: CSSProperties;
}) {
  return (
    <div style={{ display: "block", flexShrink: 0, fontSize, height, lineHeight: `${height}px`, whiteSpace: "nowrap", ...style }}>
      {toLineText(children)}
    </div>
  );
}

function Block({ block }: { block: ScheduleWeekImageBlock }) {
  const { fill, text } = CAREER_IMAGE_COLORS[block.careerColor];

  return (
    <div
      style={{
        backgroundColor: fill,
        borderRadius: 10,
        color: text,
        display: "flex",
        flexDirection: "column",
        flexShrink: 0,
        height: BLOCK_HEIGHT,
        marginBottom: BLOCK_GAP,
        padding: `${BLOCK_PADDING_Y}px ${BLOCK_PADDING_X}px`,
      }}
    >
      <TextLine fontSize={30} height={NAME_HEIGHT} style={{ overflow: "hidden", textOverflow: "ellipsis" }}>
        {block.displayName}
      </TextLine>
      <TextLine fontSize={22} height={DETAIL_HEIGHT}>{block.detail}</TextLine>
    </div>
  );
}

function DayColumn({ day, width }: { day: ScheduleWeekImageDay; width: number }) {
  return (
    <div
      style={{
        backgroundColor: COLUMN_SURFACE,
        borderRadius: 16,
        display: "flex",
        flexDirection: "column",
        padding: COLUMN_PADDING,
        width,
      }}
    >
      <TextLine fontSize={30} height={HEADING_HEIGHT}>{day.heading}</TextLine>
      {day.timeRanges.length === 0 && (
        <TextLine fontSize={24} height={TIME_HEIGHT}>Sin guardias</TextLine>
      )}
      {day.timeRanges.map(({ blocks, time }) => (
        <div key={time} style={{ display: "flex", flexDirection: "column", flexShrink: 0 }}>
          <TextLine fontSize={26} height={TIME_HEIGHT}>{time}</TextLine>
          {blocks.map((block, index) => <Block block={block} key={index} />)}
        </div>
      ))}
    </div>
  );
}

function ScheduleWeekImage({ model }: { model: ScheduleWeekImageModel }) {
  const columnCount = model.days.length;
  const columnWidth = (IMAGE_WIDTH - 2 * PADDING - (columnCount - 1) * COLUMN_GAP) / columnCount;

  return (
    <div
      style={{
        backgroundColor: WHITE,
        color: INK,
        display: "flex",
        flexDirection: "column",
        height: "100%",
        padding: PADDING,
        width: "100%",
      }}
    >
      <TextLine fontSize={48} height={TITLE_HEIGHT}>{model.title}</TextLine>
      <TextLine fontSize={30} height={PERIOD_HEIGHT}>{model.period}</TextLine>
      <div style={{ display: "flex", flexGrow: 1, gap: COLUMN_GAP, marginTop: HEADER_GAP }}>
        {model.days.map((day) => <DayColumn day={day} key={day.heading} width={columnWidth} />)}
      </div>
    </div>
  );
}

/** PNG bytes. Reading them here turns a rendering failure into a rejection, not a broken file. */
export function renderScheduleWeekImage(model: ScheduleWeekImageModel): Promise<ArrayBuffer> {
  return new ImageResponse(<ScheduleWeekImage model={model} />, {
    height: getImageHeight(model),
    width: IMAGE_WIDTH,
  }).arrayBuffer();
}
