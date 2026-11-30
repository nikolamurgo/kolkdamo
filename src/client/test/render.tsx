import { render } from '@testing-library/react'
import { I18nextProvider } from 'react-i18next'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { initI18n } from '../i18n'
import { routes } from '../routes'

/** Renders the whole app shell at a given URL, like a real visit. */
export function renderApp(path = '/') {
  const i18n = initI18n()
  const router = createMemoryRouter(routes, { initialEntries: [path] })
  const result = render(
    <I18nextProvider i18n={i18n}>
      <RouterProvider router={router} />
    </I18nextProvider>,
  )
  return { ...result, router, i18n }
}
