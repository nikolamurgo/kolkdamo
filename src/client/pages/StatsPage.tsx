import { ChartColumn } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { EmptyPage } from '../components/EmptyPage'
import { PageHeader } from '../components/PageHeader'

export function StatsPage() {
  const { t } = useTranslation()
  return (
    <>
      <PageHeader title={t('stats.title')} />
      <EmptyPage icon={ChartColumn} title={t('stats.emptyTitle')} body={t('stats.emptyBody')} />
    </>
  )
}
