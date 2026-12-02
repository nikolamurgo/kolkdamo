/**
 * Sets the word forms an account's Slovenian texts use: the grammatical gender
 * ("plačal" / "plačala") and the name in the dative case ("Dolguješ …").
 *
 *   npm run user:set-grammar -- --id A --gender m|f --dative <name in dative> [--remote]
 */
import { d1, main, readArgs, target } from './lib/cli.ts'
import { findUserSql, parseDative, parseGender, parseUserId, setGrammarSql } from './lib/users.ts'

await main(async () => {
  const args = readArgs({
    id: { type: 'string' },
    gender: { type: 'string' },
    dative: { type: 'string' },
  })
  const id = parseUserId(args.id)
  const gender = parseGender(args.gender)
  const nameDative = parseDative(args.dative)
  const remote = args.remote === true

  if (d1(findUserSql({ id }), remote).length === 0) {
    throw new Error(`There is no account ${id} in the ${target(remote)}.`)
  }
  d1(setGrammarSql(id, gender, nameDative), remote)
  console.log(`✓ Account ${id} updated in the ${target(remote)}.`)
})
