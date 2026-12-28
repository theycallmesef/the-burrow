/** What each child who earns holds, in the family file's order, once their asks are set aside: one five-digit balance, the rest under 10,000. */
export const STRESS_BALANCES = [99_999, 9_999, 8_888, 4_040, 707, 1] as const;

/** How many unread letters wait for the first child who earns coin. */
export const STRESS_LETTERS = 120;
