import { Alert, Button } from '@umkmall/ui'
import { useEffect, useState } from 'react'
import { tabStore } from '../../lib/outbox'
import { dismissOtherDevice, keptOtherDevice, otherDeviceBanner } from './-other-device'

/** R9 a4-09: the cashier is also signed in on another device; stays until "Mengerti". */
export function OtherDeviceBanner() {
  const [name, setName] = useState<string | null>(null)
  useEffect(() => setName(keptOtherDevice(tabStore())), [])
  if (!name) return null
  return (
    <Alert
      variant="warning"
      size="small"
      role="status"
      action={
        <Button
          type="outline"
          color="light"
          size="small"
          width="auto"
          onClick={() => {
            dismissOtherDevice(tabStore())
            setName(null)
          }}
        >
          Mengerti
        </Button>
      }
    >
      {otherDeviceBanner(name)}
    </Alert>
  )
}
