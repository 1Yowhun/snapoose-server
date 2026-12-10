const WIB_OFFSET_HOURS = 7;
export function setWibTime(date: Date, hour = 23, minute = 0): Date {
  const wib = new Date(date.getTime() + WIB_OFFSET_HOURS * 60 * 60 * 1000);

  return new Date(
    Date.UTC(
      wib.getUTCFullYear(),
      wib.getUTCMonth(),
      wib.getUTCDate(),
      hour - WIB_OFFSET_HOURS,
      minute,
    ),
  );
}
