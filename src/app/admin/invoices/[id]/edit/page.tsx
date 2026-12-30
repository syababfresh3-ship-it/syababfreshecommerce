import { InvoiceForm } from '../../invoice-form'

export const dynamic = 'force-dynamic'

// Edit dokumen Refrens (= batal & cipta semula melalui API, nombor dikekalkan). Penuh (pengecualian AGENTS.md, sama seperti borang cipta).
export default async function EditRefrensInvoicePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  return (
    <div className="p-4 md:p-6">
      <InvoiceForm editId={id} />
    </div>
  )
}
