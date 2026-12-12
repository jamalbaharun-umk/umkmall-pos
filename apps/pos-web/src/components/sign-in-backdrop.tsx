import type { ReactNode } from 'react'

/**
 * The sign-in pages' backdrop: a blurred photo of a warung owner ringing up a sale on Tokolio, under a deep purple
 * veil, with the sign-in card on top. The photo is blurred in the file (16 KB), so the browser does no blur work, and
 * it is decoration only (empty alt). The card keeps its own opaque surface, so text contrast does not depend on it.
 */
export function SignInBackdrop({ children, className = '' }: { children: ReactNode; className?: string }) {
  return (
    <main className={`relative isolate flex min-h-svh items-center justify-center overflow-hidden bg-default-secondary px-4 ${className}`}>
      <img
        src="/masuk-latar.webp"
        srcSet="/masuk-latar-kecil.webp 600w, /masuk-latar.webp 1200w"
        sizes="100vw"
        alt=""
        aria-hidden="true"
        decoding="async"
        className="absolute inset-0 -z-20 h-full w-full scale-105 object-cover"
      />
      <div aria-hidden="true" className="absolute inset-0 -z-10 bg-gradient-brand-end/55" />
      {children}
    </main>
  )
}
