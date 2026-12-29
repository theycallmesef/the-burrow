import { call, type Person } from './api.ts';
import { readKoinFamily } from './screens/wall-settings/koin/koin-client.ts';
import type { KoinStory } from './wall/koin/koin-wall.ts';

/**
 * The balances this person may see, by who holds them: a parent every kid's, a kid their own, a guest none. Only
 * somebody who earns, or still has or owes something, has one to show.
 */
export async function readBalances(me: Pick<Person, 'id' | 'role'>): Promise<Map<string, number>> {
  if (me.role === 'guest') return new Map();
  const held = me.role === 'admin'
    ? (await readKoinFamily()).people
    : [{ id: me.id, ...(await call<Pick<KoinStory, 'balance' | 'earns'>>('/api/m/tasks/koin')) }];
  return new Map(held.filter((one) => one.earns || one.balance !== 0).map((one) => [one.id, one.balance]));
}
