import { useCallback, useEffect, useState } from 'react'
import { requestPersistentStorage } from './offlineDb'
import { listQueue, pendingConsentCount, pendingFieldRegistryCount, pendingPhotoCount, pendingShareCount, QUEUE_CHANGED_EVENT, syncNow, type SyncSummary } from './syncEngine'
import { warmUpOcr } from '../ocr/meterOcr'

/** Fired after a sync that confirmed readings, with the updated customers. */
export const SYNCED_EVENT = 'undreocol:synced'
const AUTO_SYNC_MS = 60_000

export type SyncStatus = {
  conflicts: number
  isOnline: boolean
  isSyncing: boolean
  lastSyncAt: string | null
  pending: number
  photosPending: number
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
  const [counts, setCounts] = useState({ conflicts: 0, pending: 0, photosPending: 0, rejected: 0 })
  const [lastSyncAt, setLastSyncAt] = useState<string | null>(null)

  const refreshCounts = useCallback(async () => {
    const queue = await listQueue().catch(() => [])
    const photosPending = await pendingPhotoCount().catch(() => 0)
    setCounts({
      conflicts: queue.filter((item) => item.status === 'conflict').length,
      pending: queue.filter((item) => item.status === 'pending').length,
      photosPending,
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
    // Start after the first render (not synchronously inside the effect).
    const initial = window.setTimeout(() => {
      void refreshCounts()
      void runSync()
      // Download the OCR engine while there is signal (cached for offline use).
      warmUpOcr()
    }, 0)

    const goOnline = () => { setIsOnline(true); warmUpOcr(); void runSync() }
    const goOffline = () => setIsOnline(false)
    const onQueueChanged = () => void refreshCounts()
    window.addEventListener('online', goOnline)
    window.addEventListener('offline', goOffline)
    window.addEventListener(QUEUE_CHANGED_EVENT, onQueueChanged)
    const timer = window.setInterval(() => {
      void Promise.all([listQueue(), pendingPhotoCount(), pendingConsentCount(), pendingShareCount(), pendingFieldRegistryCount()]).then(([queue, photos, consents, shares, registros]) => {
        if (navigator.onLine && (photos > 0 || consents > 0 || shares > 0 || registros > 0 || queue.some((item) => item.status === 'pending'))) void runSync()
      }).catch(() => undefined)
    }, AUTO_SYNC_MS)

    return () => {
      window.removeEventListener('online', goOnline)
      window.removeEventListener('offline', goOffline)
      window.removeEventListener(QUEUE_CHANGED_EVENT, onQueueChanged)
      window.clearInterval(timer)
      window.clearTimeout(initial)
    }
  }, [refreshCounts, runSync])

  return { ...counts, isOnline, isSyncing, lastSyncAt, syncNow: runSync }
}
