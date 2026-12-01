import { Alert, Button, CheckBox, Select, TextField } from '@umkmall/ui/primitives'
import { Link, useNavigate, useRouter } from '@tanstack/react-router'
import { useState, type FormEvent } from 'react'
import { notifySuccess, showError } from '@/lib/feedback'
import { Panel } from '@/components/page'
import { GENERIC_ERROR, placeErrors } from '@/lib/refusal'
import { staffErrors, type Errors } from '@/lib/validate'
import { saveStaff, type Role, type Staff } from './-api'
import { nextRoleIds } from './-role-pick'
import { ActionRow } from '@/components/action-row'

/**
 * Lakasir's user form, for POS staff: a cashier signs in with a PIN on a bound device (U4), so name, PIN (+ confirm)
 * and roles replace Lakasir's email/password/phone/address. On edit an empty PIN keeps the current one.
 */
export function StaffForm({ member, roles }: { member?: Staff; roles: Role[] }) {
  const navigate = useNavigate()
  const router = useRouter()
  const defaults = roles.filter((r) => r.name === 'Kasir').map((r) => r.id)
  const [name, setName] = useState(member?.name ?? '')
  const [pin, setPin] = useState('')
  const [pin2, setPin2] = useState('')
  const [roleIds, setRoleIds] = useState<string[]>(member?.roles.map((r) => r.id) ?? defaults)
  const [active, setActive] = useState(member?.active ?? true)
  const [error, setError] = useState<string>()
  const [errors, setErrors] = useState<Errors>({})
  const [busy, setBusy] = useState(false)
  const clear = (field: string) => setErrors(({ [field]: _gone, ...rest }) => rest)

  async function submit(e: FormEvent, again = false) {
    e.preventDefault()
    if (busy) return
    setError(undefined)
    const found = staffErrors({ name, pin, pin2 }, Boolean(member))
    setErrors(found)
    const verb = member ? 'menyimpan staf' : 'menambah staf'
    if (Object.keys(found).length) return showError({ status: 422, error: 'Beberapa isian belum benar. Periksa yang ditandai merah.' }, verb)
    setBusy(true)
    const res = await saveStaff({
      data: { id: member?.id, name: name.trim(), pin: pin || undefined, roleIds, active },
    }).catch(() => ({ ok: false as const, error: GENERIC_ERROR, status: 0 }))
    setBusy(false)
    if (!res.ok) {
      const placed = placeErrors(res, ['name', 'pin', 'roleIds'])
      setErrors(placed.byField)
      // R9-a9-03: no answer at all (no signal): the dialog already says so, a second inline line would only contradict it.
      setError('status' in res && res.status === 0 ? undefined : placed.formError)
      return showError(res, verb)
    }
    // F9-01: a new cashier still needs a paired phone to sign in on; the list says so next.
    notifySuccess(member ? 'Staf disimpan' : `${name.trim()} ditambahkan. Berikutnya: pasang HP kasir.`)
    if (again) {
      setName('')
      setPin('')
      setPin2('')
      setRoleIds(defaults)
    } else await navigate({ to: '/staf', search: member ? {} : { baru: name.trim() } })
    // The first staff member ends solo-owner mode: the shell's menu (root loader) shows Staf again.
    if (!member) await router.invalidate()
  }

  const digits = (s: string) => s.replace(/\D/g, '').slice(0, 8)

  return (
    <form noValidate onSubmit={(e) => void submit(e)} className="flex flex-col gap-6">
      <Panel className="grid gap-5 p-6 md:grid-cols-2">
        <div className="md:col-span-2">
          <TextField
            label="Nama"
            value={name}
            onChange={(e) => {
              setName(e.target.value)
              clear('name')
            }}
            maxLength={100}
            required
            error={errors.name}
          />
        </div>
        <TextField
          label={member ? 'PIN baru' : 'PIN'}
          type="password"
          showReveal
          inputMode="numeric"
          autoComplete="new-password"
          placeholder={member ? 'Kosongkan bila tetap' : '4–8 angka'}
          value={pin}
          onChange={(e) => {
            setPin(digits(e.target.value))
            clear('pin')
          }}
          required={!member}
          error={errors.pin}
        />
        <TextField
          label="Ketik PIN sekali lagi"
          type="password"
          showReveal
          inputMode="numeric"
          autoComplete="new-password"
          value={pin2}
          onChange={(e) => {
            setPin2(digits(e.target.value))
            clear('pin2')
          }}
          required={!member}
          error={errors.pin2}
        />
        {/* F9-07 and plain words for the staff form: what the PIN is for, and one PIN per person. */}
        <p className="-mt-2 text-sm text-default-secondary md:col-span-2">
          Staf memakai PIN ini untuk masuk di HP kasir. Beri tiap staf PIN yang berbeda, supaya jelas siapa yang
          mencatat penjualan.
        </p>
        <Select
          label="Peran"
          multiple
          options={roles.map((r) => ({ value: r.id, label: r.name }))}
          value={roleIds}
          onValueChange={(next) => setRoleIds((prev) => (member ? next : nextRoleIds(prev, next, defaults, roles)))}
          placeholder="Tanpa peran"
          emptyMessage="Belum ada peran"
          error={errors.roleIds}
        />
        <p className="-mt-2 text-sm text-default-secondary md:col-span-2">
          Peran menentukan apa yang boleh dibuka. Kasir: hanya jualan. Admin: hampir semua, kecuali staf dan pembayaran
          online.
        </p>
        {member && (
          <div className="flex items-end pb-3">
            <CheckBox
              label="Aktif (bisa masuk dengan PIN)"
              checked={active}
              onChange={(e) => setActive(e.target.checked)}
            />
          </div>
        )}
      </Panel>
      {error && <Alert variant="danger">{error}</Alert>}
      <ActionRow>
        <Button asChild type="outline" color="light" size="small" width="auto">
          <Link to="/staf">Batal</Link>
        </Button>
        {!member && (
          <Button
            type="outline"
            color="light"
            size="small"
            width="auto"
            disabled={busy}
            onClick={(e) => void submit(e as unknown as FormEvent, true)}
          >
            Simpan & tambah lagi
          </Button>
        )}
        <Button htmlType="submit" type="primary" color="primary" size="small" width="auto" isLoading={busy}>
          {member ? 'Simpan perubahan' : 'Simpan'}
        </Button>
      </ActionRow>
    </form>
  )
}
