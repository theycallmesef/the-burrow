import type { LimitedField } from '../../shared/limits.ts';
import { leftHint } from './limits.ts';

/** An input's "n left" hint beside its label, once `value` nears `field`'s limit (`leftHint`, #297); nothing further off. */
export function Left({ field, value }: { field: LimitedField; value: string }) {
  const hint = leftHint(field, value);
  return hint ? <small className="meta" data-left={field}> {hint}</small> : null;
}
