import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { PageHeader } from '../components/PageHeader'
import { setNavDirection } from '../navigation'

export function NotFoundPage() {
  const { t } = useTranslation()
  return (
    <>
      <PageHeader title={t('notFound.title')} />
      <Link to="/" onClick={() => setNavDirection('back')} className="font-bold text-brand">
        {t('notFound.back')}
      </Link>
    </>
  )
}
