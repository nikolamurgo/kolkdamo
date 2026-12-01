/**
 * Input checks and SQL for the account scripts. Kept free of Node APIs so the
 * Worker tests can run the exact same statements against a real D1 database.
 */

import { MIN_PASSWORD_LENGTH } from '../../src/shared/password.ts'
import { GENDERS, isUserId, type Gender, type UserId } from '../../src/shared/users.ts'

export function parseUserId(value: string | undefined): UserId {
  const id = value?.trim().toUpperCase()
  if (isUserId(id)) return id
  throw new Error('--id must be A or B')
}

export function parseName(value: string | undefined): string {
  const name = value?.trim() ?? ''
  if (name.length < 1 || name.length > 40) throw new Error('--name must be 1–40 characters')
  return name
}

export function parseGender(value: string | undefined): Gender {
  const gender = value?.trim().toLowerCase()
  if (GENDERS.includes(gender as Gender)) return gender as Gender
  throw new Error('--gender must be m or f')
}

/** The name in the dative case, e.g. for "Dolguješ …". */
export function parseDative(value: string | undefined): string {
  const dative = value?.trim() ?? ''
  if (dative.length < 1 || dative.length > 40) throw new Error('--dative must be 1–40 characters')
  return dative
}

/** Emails are stored lowercased, so login can compare them exactly. */
export function parseEmail(value: string | undefined): string {
  const email = value?.trim().toLowerCase() ?? ''
  if (!/^[^\s@'"]+@[^\s@'"]+\.[^\s@'"]+$/.test(email) || email.length > 254) {
    throw new Error('--email is not a valid email address')
  }
  return email
}

export function checkPassword(password: string, confirmation: string): void {
  if (password !== confirmation) throw new Error('The passwords do not match')
  if (password.length < MIN_PASSWORD_LENGTH) {
    throw new Error(`The password must have at least ${MIN_PASSWORD_LENGTH} characters`)
  }
}

/** A SQL string literal. Inputs are validated first; this also escapes quotes. */
export function literal(value: string): string {
  return `'${value.replaceAll("'", "''")}'`
}

export function findUserSql(where: { id?: UserId; email?: string }): string {
  const conditions = [
    where.id ? `id = ${literal(where.id)}` : null,
    where.email ? `email = ${literal(where.email)}` : null,
  ].filter(Boolean)
  return `SELECT id, email FROM users WHERE ${conditions.join(' OR ')};`
}

export function createUserSql(user: {
  id: UserId
  name: string
  email: string
  passwordHash: string
  gender: Gender
  nameDative: string
}): string {
  return (
    'INSERT INTO users (id, name, email, password_hash, gender, name_dative) VALUES (' +
    [user.id, user.name, user.email, user.passwordHash, user.gender, user.nameDative]
      .map(literal)
      .join(', ') +
    ');'
  )
}

/** Sets the word forms used in Slovenian texts. */
export function setGrammarSql(id: UserId, gender: Gender, nameDative: string): string {
  return `UPDATE users SET gender = ${literal(gender)}, name_dative = ${literal(nameDative)} WHERE id = ${literal(id)};`
}

/** Sets a new password and signs the user out everywhere. */
export function resetPasswordSql(email: string, passwordHash: string): string[] {
  return [
    `UPDATE users SET password_hash = ${literal(passwordHash)} WHERE email = ${literal(email)};`,
    `DELETE FROM sessions WHERE user_id IN (SELECT id FROM users WHERE email = ${literal(email)});`,
  ]
}
