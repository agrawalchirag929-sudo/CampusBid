export function formatPaise(amountPaise: number): string {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 2,
  }).format(amountPaise / 100);
}

export function parseRupeesToPaise(value: string): number | null {
  const normalized = value.trim();
  const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(normalized);
  if (!match) return null;
  const wholeRupees = Number(match[1]);
  const paise = Number((match[2] ?? '').padEnd(2, '0'));
  if (!Number.isSafeInteger(wholeRupees)) return null;
  const total = wholeRupees * 100 + paise;
  return Number.isSafeInteger(total) ? total : null;
}

export function formatDateTimeLocal(date: Date): string {
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 16);
}
