/**
 * Sets a new password for an account and signs it out on every device.
 *
 *   npm run user:reset-password -- --email <email> [--remote]
 */
import { hashPassword } from '../src/shared/password.ts'
import { askHidden, d1, main, readArgs, target } from './lib/cli.ts'
import { checkPassword, findUserSql, parseEmail, resetPasswordSql } from './lib/users.ts'

await main(async () => {
  const args = readArgs({ email: { type: 'string' } })
  const email = parseEmail(args.email)
  const remote = args.remote === true

  console.log(`Resetting the password of ${email} in the ${target(remote)}.`)
  if (d1(findUserSql({ email }), remote).length === 0) {
    throw new Error('There is no account with this email.')
  }

  const password = await askHidden('New password: ')
  checkPassword(password, await askHidden('Repeat new password: '))
  const passwordHash = await hashPassword(password)

  d1(resetPasswordSql(email, passwordHash).join('\n'), remote)
  console.log('✓ Password changed. The account is signed out on all devices.')
})
