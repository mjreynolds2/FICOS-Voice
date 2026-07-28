import { z } from "zod";

export const TEXAS_TIME_ZONES = ["America/Chicago", "America/Denver"] as const;

export const texasTimeZoneSchema = z.enum(TEXAS_TIME_ZONES);

type LocalDateTime = {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
};

function partsAt(date: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  return Object.fromEntries(
    parts
      .filter((part) => part.type !== "literal")
      .map((part) => [part.type, Number(part.value)]),
  ) as Record<keyof LocalDateTime, number>;
}

export function texasLocalDateTimeToUtc(
  local: LocalDateTime,
  timeZone: (typeof TEXAS_TIME_ZONES)[number],
) {
  texasTimeZoneSchema.parse(timeZone);
  const desired = Date.UTC(
    local.year,
    local.month - 1,
    local.day,
    local.hour,
    local.minute,
  );
  let candidate = new Date(desired);
  for (let iteration = 0; iteration < 3; iteration += 1) {
    const rendered = partsAt(candidate, timeZone);
    const renderedAsUtc = Date.UTC(
      rendered.year,
      rendered.month - 1,
      rendered.day,
      rendered.hour,
      rendered.minute,
    );
    candidate = new Date(candidate.getTime() + (desired - renderedAsUtc));
  }
  const verified = partsAt(candidate, timeZone);
  if (
    verified.year !== local.year ||
    verified.month !== local.month ||
    verified.day !== local.day ||
    verified.hour !== local.hour ||
    verified.minute !== local.minute
  ) {
    throw new Error(
      "The requested Texas local time does not exist because of a timezone transition.",
    );
  }
  return candidate;
}
