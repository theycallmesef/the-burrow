/** An input's "n left" hint beside its label, once it nears its limit (`leftHint` in client/src/limits.ts, #297). */
export function Left({ hint, field }: { hint: string | undefined; field: string }) {
  return hint ? <small className="meta ak-left" data-left={field}> {hint}</small> : null;
}
