/** The two accounts. Everything that belongs to a person points at one of these ids. */
export const USER_IDS = ['A', 'B'] as const
export type UserId = (typeof USER_IDS)[number]

export function isUserId(value: unknown): value is UserId {
  return USER_IDS.includes(value as UserId)
}
