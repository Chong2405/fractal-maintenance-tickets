export function localDayBounds(from: string, before: string) {
  function parse(value: string) {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
    if (!match) throw new Error("Enter a valid calendar date");
    const year = Number(match[1]),
      month = Number(match[2]),
      day = Number(match[3]);
    const date = new Date(year, month - 1, day);
    if (
      date.getFullYear() !== year ||
      date.getMonth() !== month - 1 ||
      date.getDate() !== day
    )
      throw new Error("Enter a valid calendar date");
    return date;
  }
  const start = from ? parse(from) : undefined;
  const end = before ? parse(before) : undefined;
  if (start && end && start > end)
    throw new Error("Start date must not be after end date");
  if (end) end.setDate(end.getDate() + 1);
  return {
    createdFrom: start?.toISOString(),
    createdBefore: end?.toISOString(),
  };
}
