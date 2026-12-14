import { TYPE_ROLES } from '../../shared/look-settings.ts';

/** The five type roles as declarations a base block carries, minus any named in `drop`. */
export const roleBlock = (drop: string[] = []) =>
  '\n  ' + TYPE_ROLES.filter((r) => !drop.includes(r.name)).map((r) => `${r.name}: serif;`).join(' ');
