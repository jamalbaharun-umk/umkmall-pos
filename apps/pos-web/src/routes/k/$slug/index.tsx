import { Alert, Button, Chip, Dialog, SegmentedControl, Skeleton, TextField } from '@lapak/ui/primitives'
import { createFileRoute, useNavigate, useRouter } from '@tanstack/react-router'
import { useEffect, useState } from 'react'
import { ActionRow } from '@/components/action-row'
import { ListPager } from '@/components/list-pager'
import { notifySuccess, showError } from '@/lib/feedback'
import { rupiah } from '@/lib/rupiah'
import { loadCatalog, sendOrder, type CatalogPage, type CatalogProduct } from '../-api'
import { itemsOf, linesOf, orderMessage, phoneText, step, totalOf, waLink, type Cart, type Sent } from '../-wa'

// G2b "Katalog online" (plan 2026-12-15-006, design 88a): the store's public page on the buyer's phone. No sign-in.
// The buyer picks products, the page saves a code, and WhatsApp opens with a message for the store; nothing is paid here.

const PER_PAGE = 20

type Search = { q?: string; kategori?: string; page?: number }

export const Route = createFileRoute('/k/$slug/')({
  validateSearch: (s: Record<string, unknown>): Search => ({
    q: typeof s.q === 'string' && s.q.trim() ? s.q.slice(0, 60) : undefined,
    kategori: typeof s.kategori === 'string' && /^[0-9a-f-]{36}$/i.test(s.kategori) ? s.kategori : undefined,
    page: typeof s.page === 'number' && s.page >= 1 ? Math.floor(s.page) : undefined,
  }),
  loaderDeps: ({ search }) => search,
  loader: ({ params, deps }) =>
    loadCatalog({
      data: { slug: params.slug, q: deps.q ?? '', category: deps.kategori, page: deps.page ?? 1, perPage: PER_PAGE },
    }),
  head: () => ({ meta: [{ title: 'Katalog toko' }, { name: 'robots', content: 'noindex' }] }),
  pendingComponent: Loading,
  component: CatalogScreen,
})

function Frame({ children }: { children: React.ReactNode }) {
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-2xl flex-col gap-4 bg-default-primary p-4 pb-28">
      {children}
      <p className="mt-auto pt-6 text-center text-xs text-default-secondary">Katalog dibuat dengan Tokolio</p>
    </main>
  )
}

function Loading() {
  return (
    <Frame>
      <div role="status" aria-label="Memuat barang" className="flex flex-col gap-3">
        <Skeleton className="h-8 w-2/3" />
        <Skeleton className="h-11 w-full" />
        {[0, 1, 2, 3].map((i) => (
          <Skeleton key={i} className="h-20 w-full" />
        ))}
        <span className="text-sm text-default-secondary">Memuat barang...</span>
      </div>
    </Frame>
  )
}

function CatalogScreen() {
  const answer = Route.useLoaderData()
  const router = useRouter()
  if (!answer.ok)
    return (
      <Frame>
        <Alert variant="danger">{answer.error}</Alert>
        <ActionRow align="start">
          <Button type="primary" color="primary" onClick={() => void router.invalidate()}>
            Coba lagi
          </Button>
        </ActionRow>
      </Frame>
    )
  const page = answer.data
  if (page.state !== 'open')
    return (
      <Frame>
        <section className="flex flex-col gap-2 rounded-[12px] border border-default-primary p-4">
          <h1 className="text-xl font-semibold text-default-primary">
            {page.state === 'closed' ? 'Katalog sedang tutup' : 'Katalog tidak ditemukan'}
          </h1>
          <p className="text-default-primary">
            {page.state === 'closed' ? 'Katalog toko ini sedang tidak dibuka.' : 'Periksa lagi alamat katalognya.'}
          </p>
          {page.state === 'closed' && (
            <p className="text-sm text-default-secondary">Hubungi toko langsung bila ingin memesan.</p>
          )}
        </section>
      </Frame>
    )
  return <OpenCatalog page={page} />
}

function OpenCatalog({ page }: { page: Extract<CatalogPage, { state: 'open' }> }) {
  const { slug } = Route.useParams()
  const search = Route.useSearch()
  const navigate = useNavigate({ from: Route.fullPath })
  const [cart, setCart] = useState<Cart>({})
  const [text, setText] = useState(search.q ?? '')
  const [ordering, setOrdering] = useState(false)
  const [sent, setSent] = useState<{ sent: Sent; message: string } | null>(null)
  const pageNo = search.page ?? 1

  // Typing searches after a short pause, from the first page.
  useEffect(() => {
    const t = setTimeout(() => {
      if ((search.q ?? '') !== text.trim())
        void navigate({ search: (s: Search) => ({ ...s, q: text.trim() || undefined, page: undefined }), replace: true })
    }, 400)
    return () => clearTimeout(t)
  }, [text, search.q, navigate])

  if (sent)
    return (
      <Frame>
        <SentScreen
          sent={sent.sent}
          message={sent.message}
          onBack={() => {
            setSent(null)
            setCart({})
          }}
        />
      </Frame>
    )

  const items = itemsOf(cart)
  const add = (p: CatalogProduct, by: 1 | -1) => setCart((c) => step(c, { productId: p.id, name: p.name, price: p.price }, by))

  return (
    <Frame>
      <header className="flex flex-col gap-1">
        <h1 className="text-2xl font-bold text-default-primary">{page.store.name}</h1>
        {page.store.address && <p className="text-sm text-default-secondary">{page.store.address}</p>}
        <p className="text-sm text-default-primary">
          Pesan di sini, lalu kirim lewat WhatsApp ke toko. Bayar di toko atau saat barang diantar. Belum ada pembayaran
          online.
        </p>
      </header>

      <TextField label="Cari barang" value={text} onChange={(e) => setText(e.target.value)} type="search" />
      {page.categories.length > 0 && (
        <div className="flex gap-2 overflow-x-auto pb-1" role="group" aria-label="Kategori">
          <Chip
            state={!search.kategori ? 'active' : 'default'}
            aria-pressed={!search.kategori}
            onClick={() => void navigate({ search: (s: Search) => ({ ...s, kategori: undefined, page: undefined }) })}
          >
            Semua
          </Chip>
          {page.categories.map((c) => (
            <Chip
              key={c.id}
              state={search.kategori === c.id ? 'active' : 'default'}
              aria-pressed={search.kategori === c.id}
              onClick={() => void navigate({ search: (s: Search) => ({ ...s, kategori: c.id, page: undefined }) })}
            >
              {c.name}
            </Chip>
          ))}
        </div>
      )}

      {page.products.length === 0 ? (
        <p className="rounded-[12px] border border-default-primary p-4 text-default-secondary">
          Tidak ada barang yang cocok. Coba kata lain.
        </p>
      ) : (
        <ul className="flex flex-col divide-y divide-default-primary rounded-[12px] border border-default-primary">
          {page.products.map((p) => (
            <ProductRow key={p.id} slug={slug} p={p} qty={cart[p.id]?.qty ?? 0} onStep={(by) => add(p, by)} />
          ))}
        </ul>
      )}
      <ListPager
        page={pageNo}
        perPage={PER_PAGE}
        total={page.total}
        shown={page.products.length}
        noun="barang"
        onPage={(n) => void navigate({ search: (s: Search) => ({ ...s, page: n > 1 ? n : undefined }) })}
      />
      <p className="text-sm text-default-secondary">
        Harga bisa berubah. Toko memakai harga hari barang diambil atau diantar, dan menyebutnya di WhatsApp bila berbeda.
      </p>

      {items > 0 && (
        <div className="fixed inset-x-0 bottom-0 border-t border-default-primary bg-default-primary p-3">
          <div className="mx-auto flex max-w-2xl items-center justify-between gap-3">
            <span className="text-default-primary">
              {items} barang, {rupiah(totalOf(cart))}
            </span>
            <Button type="primary" color="primary" width="auto" onClick={() => setOrdering(true)}>
              Lihat pesanan
            </Button>
          </div>
        </div>
      )}
      {ordering && (
        <OrderDialog
          slug={slug}
          store={page.store}
          cart={cart}
          onClose={() => setOrdering(false)}
          onStep={(line, by) => setCart((c) => step(c, line, by))}
          onSent={(s, message) => {
            setOrdering(false)
            setSent({ sent: s, message })
            window.open(waLink(s.waPhone, message), '_blank', 'noopener')
          }}
        />
      )}
    </Frame>
  )
}

function ProductRow({ slug, p, qty, onStep }: { slug: string; p: CatalogProduct; qty: number; onStep: (by: 1 | -1) => void }) {
  return (
    <li className="flex items-center gap-3 p-3">
      {p.hasImage ? (
        <img
          src={`/k/${slug}/gambar/${p.id}`}
          alt=""
          width={56}
          height={56}
          loading="lazy"
          className="h-14 w-14 shrink-0 rounded-[8px] object-cover"
        />
      ) : (
        <span aria-hidden="true" className="h-14 w-14 shrink-0 rounded-[8px] bg-weak-brand" />
      )}
      <div className="flex min-w-0 flex-1 flex-col">
        <span className="font-medium break-words text-default-primary">{p.name}</span>
        <span className="text-sm text-default-secondary">{rupiah(p.price)}</span>
      </div>
      {p.out ? (
        <span className="rounded-[8px] bg-weak-error px-2 py-1 text-sm text-default-error">Habis</span>
      ) : (
        <div className="flex items-center gap-2">
          {qty > 0 && (
            <>
              <Button type="outline" color="primary" iconOnly aria-label={`Kurangi ${p.name}`} onClick={() => onStep(-1)}>
                -
              </Button>
              <span className="min-w-6 text-center text-default-primary" aria-live="polite">
                {qty}
              </span>
            </>
          )}
          <Button type="outline" color="primary" iconOnly aria-label={`Tambah ${p.name}`} onClick={() => onStep(1)}>
            +
          </Button>
        </div>
      )}
    </li>
  )
}

function OrderDialog({
  slug,
  store,
  cart,
  onClose,
  onStep,
  onSent,
}: {
  slug: string
  store: { name: string; delivery: boolean }
  cart: Cart
  onClose: () => void
  onStep: (line: { productId: string; name: string; price: number }, by: 1 | -1) => void
  onSent: (s: Sent, message: string) => void
}) {
  const [delivery, setDelivery] = useState(false)
  const [address, setAddress] = useState('')
  const [name, setName] = useState('')
  const [note, setNote] = useState('')
  const [nameError, setNameError] = useState<string>()
  const [busy, setBusy] = useState(false)
  const [refused, setRefused] = useState<string>()
  const lines = linesOf(cart)

  const send = async () => {
    if (!name.trim()) {
      setNameError('Isi nama supaya toko tahu pesanan siapa.')
      return
    }
    setBusy(true)
    setRefused(undefined)
    const r = await sendOrder({
      data: {
        slug,
        order: {
          name: name.trim(),
          delivery,
          note: note.trim(),
          lines: lines.map((l) => ({ productId: l.productId, qty: l.qty })),
        },
      },
    }).catch(() => ({ ok: false as const, status: 0, error: 'Pesanan belum terkirim. Sinyal putus atau server sibuk.' }))
    setBusy(false)
    if (!r.ok) {
      if (r.status === 409 || r.status === 429) return setRefused(r.error)
      showError({ status: r.status, error: r.error }, { action: 'mengirim pesanan', fallback: 'Pesanan belum terkirim.' })
      return
    }
    onSent(r.data, orderMessage(r.data, { name: name.trim(), delivery, address, note }))
  }

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()} centered title="Pesanan Anda">
      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-6 pb-6">
        {lines.length === 0 ? (
          <p className="text-default-secondary">Belum ada barang. Tambah dari katalog.</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {lines.map((l) => (
              <li key={l.productId} className="flex items-center justify-between gap-2">
                <span className="min-w-0 flex-1 break-words text-default-primary">
                  {l.qty} x {l.name}
                </span>
                <span className="text-default-primary">{rupiah(l.qty * l.price)}</span>
                <Button type="text" color="primary" iconOnly aria-label={`Kurangi ${l.name}`} onClick={() => onStep(l, -1)}>
                  -
                </Button>
              </li>
            ))}
          </ul>
        )}
        <p className="flex justify-between font-semibold text-default-primary">
          <span>Perkiraan total</span>
          <span>{rupiah(totalOf(cart))}</span>
        </p>
        {store.delivery && (
          <fieldset className="flex flex-col gap-2">
            <legend className="pb-1 text-sm font-medium text-default-primary">Cara terima</legend>
            <SegmentedControl
              options={[
                { value: 'ambil', label: 'Ambil di toko' },
                { value: 'antar', label: 'Diantar' },
              ]}
              value={delivery ? 'antar' : 'ambil'}
              onChange={(v) => setDelivery(v === 'antar')}
            />
          </fieldset>
        )}
        {delivery && (
          <div className="flex flex-col gap-1">
            <TextField label="Alamat antar" multiline rows={2} value={address} onChange={(e) => setAddress(e.target.value.slice(0, 200))} />
            <p className="text-sm text-default-secondary">
              Toko mengabari ongkos antar di WhatsApp. Alamat hanya dikirim ke toko lewat WhatsApp, tidak disimpan Tokolio.
            </p>
          </div>
        )}
        <TextField
          label="Nama Anda (wajib)"
          value={name}
          error={nameError}
          onChange={(e) => {
            setName(e.target.value.slice(0, 60))
            setNameError(undefined)
          }}
        />
        <TextField
          label="Catatan untuk toko (boleh kosong)"
          multiline
          rows={2}
          value={note}
          onChange={(e) => setNote(e.target.value.slice(0, 200))}
        />
        <p className="text-sm text-default-secondary">
          Nomor WhatsApp Anda terlihat oleh toko saat pesan dikirim. Tokolio hanya menyimpan kode, barang dan nama selama
          24 jam supaya kasir bisa memasukkannya ke keranjang.
        </p>
        {refused && <Alert variant="danger">{refused}</Alert>}
        <ActionRow>
          <Button type="outline" color="primary" disabled={busy} onClick={onClose}>
            Kembali
          </Button>
          <Button type="primary" color="primary" isLoading={busy} disabled={lines.length === 0} onClick={() => void send()}>
            Kirim lewat WhatsApp
          </Button>
        </ActionRow>
      </div>
    </Dialog>
  )
}

function SentScreen({ sent, message, onBack }: { sent: Sent; message: string; onBack: () => void }) {
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(message)
      notifySuccess('Pesan disalin')
    } catch {
      showError({ status: 0, error: 'Pesan belum bisa disalin.' }, { action: 'menyalin pesan', fallback: 'Tulis kodenya di WhatsApp.' })
    }
  }
  return (
    <section className="flex flex-col gap-3 rounded-[12px] border border-default-primary p-4" aria-live="polite">
      <h1 className="text-xl font-semibold text-default-primary">Pesanan {sent.code} siap dikirim</h1>
      <p className="text-default-primary">
        WhatsApp terbuka dengan pesan untuk toko. Tekan kirim di WhatsApp supaya toko menerima pesanan ini.
      </p>
      <Alert variant="info">Pesanan pasti setelah toko membalas di WhatsApp. Kalau belum dibalas, telepon toko.</Alert>
      <p className="text-sm text-default-secondary">
        Toko mencocokkan kode {sent.code} di pesan WhatsApp Anda sebelum menyiapkan barang. Pesanan yang tidak dikirim lewat
        WhatsApp hilang sendiri dalam 24 jam.
      </p>
      <h2 className="font-semibold text-default-primary">WhatsApp tidak terbuka?</h2>
      <p className="text-sm text-default-secondary">Tekan Salin pesan, lalu tempel di chat WhatsApp ke {phoneText(sent.waPhone)}.</p>
      <ActionRow>
        <Button type="outline" color="primary" onClick={onBack}>
          Kembali ke katalog
        </Button>
        <Button type="outline" color="primary" onClick={() => void copy()}>
          Salin pesan
        </Button>
        <Button
          type="primary"
          color="primary"
          onClick={() => window.open(waLink(sent.waPhone, message), '_blank', 'noopener')}
        >
          Buka WhatsApp
        </Button>
      </ActionRow>
    </section>
  )
}
