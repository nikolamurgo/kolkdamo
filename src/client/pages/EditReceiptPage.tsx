import { useTranslation } from 'react-i18next'
import { useParams } from 'react-router'
import type { ReceiptDetail } from '../../shared/schemas'
import { amountText, useFormat } from '../lib/format'
import { receiptPhotoUrl } from '../lib/photo'
import { useApiData } from '../lib/useApiData'
import { useBack } from '../lib/useBack'
import { FullScreenMessage } from '../receipts/form'
import { ReviewForm } from '../receipts/ReviewForm'
import { ExpenseForm } from './ManualExpensePage'

/** Uredi: an open receipt in the form it was made with, for either person. */
export function EditReceiptPage() {
  const { t } = useTranslation()
  const { id = '' } = useParams()
  const back = useBack(`/receipts/${encodeURIComponent(id)}`)
  const { lang } = useFormat()
  const detail = useApiData<{ receipt: ReceiptDetail }>(`/receipts/${encodeURIComponent(id)}`)
  const receipt = detail.data?.receipt

  if (detail.error && !receipt) {
    return (
      <FullScreenMessage
        message={t(detail.error.status === 404 ? 'detail.notFoundTitle' : 'detail.loadError')}
        onBack={back}
      />
    )
  }
  if (!receipt) return <div aria-busy="true" className="min-h-dvh bg-page" />
  const [item] = receipt.items
  if (receipt.status !== 'open' || !item) {
    return <FullScreenMessage message={t('manual.errors.settled')} onBack={back} />
  }
  const photoUrl = receipt.photoKey ? receiptPhotoUrl(receipt.id, receipt.photoKey) : null
  if (receipt.source === 'photo') {
    return <ReviewForm receiptId={receipt.id} initial={receipt} photoUrl={photoUrl} onBack={back} />
  }
  return (
    <ExpenseForm
      receiptId={receipt.id}
      initial={{
        amountText: amountText(receipt.totalCents, lang),
        store: receipt.store,
        description: receipt.description ?? '',
        date: receipt.date,
        payer: receipt.payer,
        owner: item.owner,
        photoUrl,
      }}
    />
  )
}
