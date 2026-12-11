/**
 * "1 task", "2 tasks", "0 tasks". Pass the plural when it isn't just +s
 * (e.g. plural(1, "entry", "entries")).
 */
export function plural(count: number, singular: string, pluralForm?: string): string {
  const word = count === 1 ? singular : (pluralForm ?? `${singular}s`);
  return `${count.toLocaleString("en-IN")} ${word}`;
}
