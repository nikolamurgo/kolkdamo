import { useTranslation } from 'react-i18next'
import type { Person } from '../../shared/schemas'
import type { LiveStatus } from '../live/connection'
import { initialOf, PERSON_CLASSES } from '../lib/people'

/**
 * The list header's live state: "Oba v živo" with both avatars while you are both in
 * the list, "Povezujem …" while the connection is coming back, otherwise nothing.
 */
export function LivePill({
  status,
  together,
  me,
  partner,
}: {
  status: LiveStatus
  together: boolean
  me: Person
  partner: Person | null
}) {
  const { t } = useTranslation()

  if (status === 'reconnecting') {
    return (
      <span
        data-testid="live-pill"
        data-state="reconnecting"
        className="appear flex h-[30px] items-center gap-1.5 rounded-full bg-card px-2.5 text-xs font-semibold text-ink-muted"
      >
        <span
          aria-hidden="true"
          className="size-[7px] rounded-full bg-ink-muted/50 motion-safe:animate-pulse"
        />
        {t('lists.live.connecting')}
      </span>
    )
  }
  if (status !== 'live' || !together || !partner) return null

  const people = [me, partner].sort((a, b) => a.id.localeCompare(b.id))
  return (
    <span
      data-testid="live-pill"
      data-state="together"
      className="appear flex h-[30px] items-center gap-1.5 rounded-full bg-card pr-2.5 pl-1 text-xs font-semibold text-ink-muted"
    >
      <span aria-hidden="true" className="flex">
        {people.map((person, i) => (
          <span
            key={person.id}
            className={`flex size-[22px] items-center justify-center rounded-full border-2 border-card text-[11px] font-bold text-white ${PERSON_CLASSES[person.id].solid} ${i > 0 ? '-ml-2' : ''}`}
          >
            {initialOf(person.name)}
          </span>
        ))}
      </span>
      <span aria-hidden="true" className="size-[7px] rounded-full bg-live" />
      {t('lists.live.both')}
    </span>
  )
}
