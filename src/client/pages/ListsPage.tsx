import { ListChecks } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { EmptyPage } from '../components/EmptyPage'
import { PageHeader } from '../components/PageHeader'

export function ListsPage() {
  const { t } = useTranslation()
  return (
    <>
      <PageHeader title={t('lists.title')} />
      <EmptyPage icon={ListChecks} title={t('lists.emptyTitle')} body={t('lists.emptyBody')} />
    </>
  )
}
