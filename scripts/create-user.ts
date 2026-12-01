/**
 * Creates one of the two accounts. The password is asked for twice and never shown.
 *
 *   npm run user:create -- --id A --name <name> --email <email> [--remote]
 */
import { hashPassword } from '../src/shared/password.ts'
import { askHidden, d1, main, readArgs, target } from './lib/cli.ts'
import {
  checkPassword,
  createUserSql,
  findUserSql,
  parseEmail,
  parseName,
  parseUserId,
} from './lib/users.ts'

await main(async () => {
  const args = readArgs({
    id: { type: 'string' },
    name: { type: 'string' },
    email: { type: 'string' },
  })
  const id = parseUserId(args.id)
  const name = parseName(args.name)
  const email = parseEmail(args.email)
  const remote = args.remote === true

  console.log(`Creating account ${id} (${email}) in the ${target(remote)}.`)
  const existing = d1(findUserSql({ id, email }), remote)
  if (existing.length > 0) {
    throw new Error(
      'An account with this id or email already exists. Use user:reset-password instead.',
    )
  }

  const password = await askHidden('Password: ')
  checkPassword(password, await askHidden('Repeat password: '))
  const passwordHash = await hashPassword(password)

  d1(createUserSql({ id, name, email, passwordHash }), remote)
  console.log(`✓ Account ${id} created.`)
})
