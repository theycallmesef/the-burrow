/** What signing in asks of a username and a password: one set of rules for server and client. */
export const USERNAME_MAX = 40;
export const PASSWORD_MIN = 8;

/** The one spelling a username is kept in. */
export const cleanUsername = (text: string): string => text.trim().toLowerCase();

/** Whether a cleaned username is usable: small letters, digits and dots, like `first.last`. */
export function isUsername(username: string): boolean {
  return username.length <= USERNAME_MAX && /^[a-z][a-z0-9]*(\.[a-z][a-z0-9]*)*$/.test(username);
}

/** Whether a name can make a page address (`slugify`, server/lib/ids.ts): it has a letter from A to Z or a digit. */
export const canMakeAddress = (name: string): boolean => /[a-z0-9]/.test(name.toLowerCase().normalize('NFKD'));

/** The codes of the refusals a form shows on the field itself; the message is the server's own words. */
export const NAME_TAKEN = 'name_taken';
export const USERNAME_TAKEN = 'username_taken';
