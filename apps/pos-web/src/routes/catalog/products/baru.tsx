import { createFileRoute } from '@tanstack/react-router'
import { NoAccess, Page, PageError, PageLoading } from '@/components/page'
import { useCan } from '@/components/shell'
import { loadCategoryChoices } from '../-api'
import { ProductForm } from './-form'

export const Route = createFileRoute('/catalog/products/baru')({
  loader: () => loadCategoryChoices({ data: undefined }),
  pendingComponent: PageLoading,
  errorComponent: PageError,
  component: CreateProduct,
})

function CreateProduct() {
  const categories = Route.useLoaderData()
  const canEdit = useCan('catalog.manage')
  return (
    <Page title="Tambah produk" crumbs={[{ label: 'Produk', to: '/catalog/products' }, { label: 'Tambah' }]}>
      {!canEdit ? (
        <NoAccess permission="Mengelola produk, kategori dan profil toko" />
      ) : (
        <ProductForm categories={categories} />
      )}
    </Page>
  )
}
