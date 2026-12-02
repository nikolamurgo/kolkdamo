import { eq } from 'drizzle-orm'
import type { Person, SessionInfo, AuthUser } from '../../shared/schemas'
import { otherUser } from '../../shared/money'
import type { Db } from '../db'
import { users } from '../db/schema'

/** The columns that make up an AuthUser; never the password hash. */
export const authUserColumns = {
  id: users.id,
  name: users.name,
  email: users.email,
  locale: users.locale,
  gender: users.gender,
  nameDative: users.nameDative,
}

/** The signed-in user plus the other person, as login and /auth/me return them. */
export async function sessionInfo(db: Db, user: AuthUser): Promise<SessionInfo> {
  const [partner] = await db
    .select({
      id: users.id,
      name: users.name,
      gender: users.gender,
      nameDative: users.nameDative,
    })
    .from(users)
    .where(eq(users.id, otherUser(user.id)))
    .limit(1)
  return { user, partner: (partner as Person | undefined) ?? null }
}
