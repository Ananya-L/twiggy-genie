/** Who owes what in a group order. Names that differ only by case are one person. */
export function split(lines: { member: string; line_total: number }[]) {
  const owed = new Map<string, { member: string; amount: number }>();
  for (const l of lines) {
    const key = l.member.toLowerCase();
    const row = owed.get(key) ?? { member: l.member, amount: 0 };
    row.amount += l.line_total;
    owed.set(key, row);
  }
  return [...owed.values()].sort((a, b) => b.amount - a.amount);
}
