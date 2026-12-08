import { existsSync, readFileSync, rmSync } from 'node:fs'
import { PIDS_FILE } from './global-setup'

export default async function globalTeardown() {
  if (!existsSync(PIDS_FILE)) return
  for (const pid of readFileSync(PIDS_FILE, 'utf8').split('\n').filter(Boolean)) {
    try {
      process.kill(Number(pid), 'SIGTERM')
    } catch {
      // already gone
    }
  }
  rmSync(PIDS_FILE, { force: true })
}
