export const AUTH_ROLES = ['student', 'admin'] as const;
export type AuthRole = (typeof AUTH_ROLES)[number];

/** Who is making the request, taken from a verified access token. */
export interface AuthContext {
  /** The token's `sub`: the same identifier reservations store as `userId`. */
  readonly userId: string;
  readonly role: AuthRole;
}
