import type { Person } from '../../shared/schemas'
import type { Gender, UserId } from '../../shared/users'

/** Each person's colours (SPEC §5): solid for avatars and chips, tint + text for pills. */
export const PERSON_CLASSES: Record<UserId, { solid: string; tint: string; text: string }> = {
  A: { solid: 'bg-person-a', tint: 'bg-person-a-tint', text: 'text-person-a-text' },
  B: { solid: 'bg-person-b', tint: 'bg-person-b-tint', text: 'text-person-b-text' },
}

/** For picking word forms; an account without one set reads as masculine. */
export function genderOf(person: Pick<Person, 'gender'> | null): Gender {
  return person?.gender ?? 'm'
}

/**
 * For "Dolguješ …": the dative, or the plain name when none is set. Passed to the
 * texts as `dative` next to `name`; only the Slovenian texts use it.
 */
export function dativeOf(person: Pick<Person, 'name' | 'nameDative'> | null): string {
  return person?.nameDative ?? person?.name ?? ''
}

export function initialOf(name: string): string {
  return name.charAt(0).toUpperCase()
}
