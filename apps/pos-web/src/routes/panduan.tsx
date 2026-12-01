import { createFileRoute, redirect } from '@tanstack/react-router'

// a1-13: "/panduan" is what an owner types or is told; the guides live under Pengaturan.
export const Route = createFileRoute('/panduan')({
  beforeLoad: () => {
    throw redirect({ to: '/pengaturan/panduan' })
  },
})
