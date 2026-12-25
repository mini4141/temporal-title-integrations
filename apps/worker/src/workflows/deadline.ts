/** The reviewer has until 17:00 on the next business day, in the tenant's own time zone. */
export function reviewDeadline(nowMs: number, timeZone: string): Temporal.Instant {
  let day = Temporal.Instant.fromEpochMilliseconds(nowMs).toZonedDateTimeISO(timeZone).toPlainDate().add({ days: 1 });
  while (day.dayOfWeek > 5) day = day.add({ days: 1 });
  return day.toZonedDateTime({ timeZone, plainTime: '17:00' }).toInstant();
}
