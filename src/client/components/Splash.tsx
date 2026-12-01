import { LogoSymbol } from './Logo'

/** Shown for the moment it takes to check the session on start. */
export function Splash() {
  return (
    <div className="flex min-h-dvh items-center justify-center bg-page" aria-busy="true">
      <div className="flex size-20 items-center justify-center rounded-[22px] bg-brand animate-pulse motion-reduce:animate-none">
        <LogoSymbol size={48} />
      </div>
    </div>
  )
}
