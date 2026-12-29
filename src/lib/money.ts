// Money is kept in whole paise, never as rupees with a decimal point, so sums
// are always exact.

// "1,250.5" or 1250.5 -> 125050. Returns null when it is not an amount of 0 or
// more with at most two decimals.
export function toPaise(value: string | number): number | null {
  const m = /^(\d{1,10})(?:\.(\d{1,2}))?$/.exec(String(value).replace(/[,\s₹]/g, ""));
  return m ? Number(m[1]) * 100 + Number((m[2] ?? "").padEnd(2, "0")) : null;
}

// 125050 -> "1250.50", for the database and for input boxes.
export function fromPaise(paise: number) {
  return `${Math.floor(paise / 100)}.${String(paise % 100).padStart(2, "0")}`;
}

// 12500000 -> "₹1,25,000.00"
export function formatRupees(paise: number) {
  const [rupees, rest] = fromPaise(Math.abs(paise)).split(".");
  const grouped = rupees.replace(/\B(?=(\d{2})*\d{3}$)/g, ",");
  return `${paise < 0 ? "-" : ""}₹${grouped}.${rest}`;
}
