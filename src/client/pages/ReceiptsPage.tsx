import { ReceiptEuro } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { EmptyPage } from '../components/EmptyPage'
import { PageHeader } from '../components/PageHeader'

export function ReceiptsPage() {
  const { t } = useTranslation()
  return (
    <>
      <PageHeader title={t('receipts.title')} />
      <EmptyPage
        icon={ReceiptEuro}
        title={t('receipts.emptyTitle')}
        body={t('receipts.emptyBody')}
      />
    </>
  )
}
