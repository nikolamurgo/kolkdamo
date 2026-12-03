import type { ReactNode } from 'react'

/** A card in place of a screen's content: not found, or couldn't load (with a button). */
export function Message({
  title,
  body,
  children,
}: {
  title?: string
  body: string
  children: ReactNode
}) {
  return (
    <div
      role="alert"
      className="appear flex flex-col items-center gap-3 rounded-[20px] bg-card px-6 py-8 text-center"
    >
      {title && <h2 className="m-0 text-lg font-bold">{title}</h2>}
      <p className="m-0 text-[15px] text-ink-muted">{body}</p>
      {children}
    </div>
  )
}
