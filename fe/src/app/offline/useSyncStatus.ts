import { useCallback, useEffect, useState } from 'react'
import { requestPersistentStorage } from './offlineDb'
import { listQueue, QUEUE_CHANGED_EVENT, syncNow, type SyncSummary } from './syncEngine'

/** Fired after a sync that confirmed readings, with the updated customers. */
export const SYNCED_EVENT = 'undrecol:synced'
const AUTO_SYNC_MS = 60_000

export type SyncStatus = {
  conflicts: number
  isOnline: boolean
  isSyncing: boolean
  lastSyncAt: string | null
  pending: number
  rejected: number
  syncNow: () => Promise<SyncSummary | null>
}

/**
 * Reader's synchronisation loop: on mount, when the connection comes back and
 * every minute while there are pending readings. Also asks the browser to keep
 * the offline data (persistent storage).
 */
export function useSyncStatus(): SyncStatus {
  const [isOnline, setIsOnline] = useState(() => (typeof navigator === 'undefined' ? true : navigator.onLine))
  const [isSyncing, setIsSyncing] = useState(false)
  const [counts, setCounts] = useState({ conflicts: 0, pending: 0, rejected: 0 })
  const [lastSyncAt, setLastSyncAt] = useState<string | null>(null)

  const refreshCounts = useCallback(async () => {
    const queue = await listQueue().catch(() => [])
    setCounts({
      conflicts: queue.filter((item) => item.status === 'conflict').length,
      pending: queue.filter((item) => item.status === 'pending').length,
      rejected: queue.filter((item) => item.status === 'rejected').length,
    })
  }, [])

  const runSync = useCallback(async () => {
    setIsSyncing(true)
    try {
      const summary = await syncNow()
      if (!summary.offline) setLastSyncAt(new Date().toISOString())
      if (summary.customers.length > 0) window.dispatchEvent(new CustomEvent(SYNCED_EVENT, { detail: summary.customers }))
      return summary
    } catch {
      return null
    } finally {
      setIsSyncing(false)
      void refreshCounts()
    }
  }, [refreshCounts])

  useEffect(() => {
    void requestPersistentStorage()
    void refreshCounts()
    void runSync()

    const goOnline = () => { setIsOnline(true); void runSync() }
    const goOffline = () => setIsOnline(false)
    const onQueueChanged = () => void refreshCounts()
    window.addEventListener('online', goOnline)
    window.addEventListener('offline', goOffline)
    window.addEventListener(QUEUE_CHANGED_EVENT, onQueueChanged)
    const timer = window.setInterval(() => {
      void listQueue().then((queue) => {
        if (navigator.onLine && queue.some((item) => item.status === 'pending')) void runSync()
      }).catch(() => undefined)
    }, AUTO_SYNC_MS)

    return () => {
      window.removeEventListener('online', goOnline)
      window.removeEventListener('offline', goOffline)
      window.removeEventListener(QUEUE_CHANGED_EVENT, onQueueChanged)
      window.clearInterval(timer)
    }
  }, [refreshCounts, runSync])

  return { ...counts, isOnline, isSyncing, lastSyncAt, syncNow: runSync }
}
