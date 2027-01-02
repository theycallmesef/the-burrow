/** What each child who earns holds, in the family file's order, once their asks are set aside: one five-digit balance, the rest under 10,000. */
export const STRESS_BALANCES = [99_999, 9_999, 8_888, 4_040, 707, 1] as const;

/** How many unread letters wait for the first child who earns coin. */
export const STRESS_LETTERS = 120;

/** Why a parent gave the stress family's coin by hand: as long as a reason may be (#294). */
export const STRESS_GIVE_REASON = 'Made up for the stress family, so that every child who earns holds the balance the checks need, written out at the longest a reason may run.';
