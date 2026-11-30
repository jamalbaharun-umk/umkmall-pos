import { Button, Dialog, Icon } from '@umkmall/ui/primitives'
import { useSyncExternalStore } from 'react'
import { dismissError, errorDialogState, subscribeErrorDialog } from '@/lib/feedback'
import { ActionRow } from '@/components/action-row'

const BUSINESS_STATUS = /^(400|409|422)$/

/**
 * The error notification dialog (guideline section 2), mounted once in the root. Title names the failed action,
 * then what happened, what to do, a small help code and the buttons: main action first in the DOM, so a phone shows
 * it on top at full width and a desktop shows it rightmost (`md:flex-row-reverse`). Below `md` the Dialog is a
 * bottom sheet, from `md` up a centred card.
 */
export function FeedbackHost() {
  const state = useSyncExternalStore(subscribeErrorDialog, errorDialogState, () => null)
  if (!state) return null

  const main = (() => {
    if (state.primary === 'retry' && state.retry) {
      const retry = state.retry
      return { label: state.retryLabel ?? 'Coba lagi', run: () => (dismissError(), retry()) }
    }
    if (state.primary === 'reload') return { label: 'Muat ulang', run: () => window.location.reload() }
    if (state.primary === 'signin') return { label: 'Masuk lagi', run: () => window.location.assign('/') }
    return null
  })()

  return (
    <Dialog open onOpenChange={(open) => !open && dismissError()} title={state.title} size="medium">
      <div role="alert" className="flex flex-col gap-4 px-6 pt-2 pb-6">
        <div className="flex gap-3">
          <Icon name="alert-circle" className="mt-0.5 size-5 shrink-0 text-default-error" />
          <div className="flex flex-col gap-3 text-sm text-default-primary">
            <div>
              <p className="text-xs font-semibold uppercase text-default-secondary">Apa yang terjadi</p>
              <p>{state.what}</p>
            </div>
            <div>
              <p className="text-xs font-semibold uppercase text-default-secondary">Yang bisa dilakukan</p>
              <p>{state.todo}</p>
            </div>
            {/* The code is for support, not for the person at the till: folded away. a6-11: a plain "the input is
                wrong" refusal (400, 409, 422 with no code of its own) says nothing support needs, so it has none. */}
            {!BUSINESS_STATUS.test(state.code) && (
              <details className="text-xs text-default-secondary">
                <summary className="flex min-h-11 cursor-pointer items-center">Rincian</summary>
                <p>Kode: {state.code}</p>
              </details>
            )}
          </div>
        </div>
        <ActionRow>
          {main ? (
            <>
              <Button type="outline" color="light" size="medium" width="auto" onClick={dismissError}>
                Tutup
              </Button>
              <Button type="primary" size="medium" width="auto" onClick={main.run}>
                {main.label}
              </Button>
            </>
          ) : (
            <Button type="primary" size="medium" width="auto" onClick={dismissError}>
              {state.closeLabel ?? 'Mengerti'}
            </Button>
          )}
        </ActionRow>
      </div>
    </Dialog>
  )
}
