import type { ReactNode } from 'react'

export function PageHeader({ title, action }: { title: string; action?: ReactNode }) {
  return (
    <header className="flex min-h-11 items-end justify-between gap-3">
      <h1 className="m-0 text-[32px] leading-tight font-extrabold tracking-tight text-balance">
        {title}
      </h1>
      {action}
    </header>
  )
}
