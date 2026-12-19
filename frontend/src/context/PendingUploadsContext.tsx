import { createContext, useCallback, useContext, useMemo, useState } from 'react'
import type { ReactNode } from 'react'

export interface PendingFailedUpload {
  id: string
  file: File
  errorMessage: string
}

interface PendingUploadsContextValue {
  getFailedUploads: (complaintId: string) => PendingFailedUpload[]
  setFailedUploads: (complaintId: string, items: PendingFailedUpload[]) => void
  removeFailedUpload: (complaintId: string, uploadId: string) => void
  clearFailedUploads: (complaintId: string) => void
}

/**
 * Pure in-memory store for failed attachment File objects during the current
 * browser session so tenants can retry failed uploads on the complaint details
 * page without creating a duplicate complaint.
 *
 * Raw image data is NEVER persisted to localStorage, sessionStorage, or IndexedDB.
 */
const PendingUploadsContext = createContext<PendingUploadsContextValue | null>(null)

export function PendingUploadsProvider({ children }: { children: ReactNode }) {
  const [failedByComplaint, setFailedByComplaint] = useState<
    Record<string, PendingFailedUpload[]>
  >({})

  const getFailedUploads = useCallback(
    (complaintId: string): PendingFailedUpload[] =>
      failedByComplaint[complaintId] ?? [],
    [failedByComplaint],
  )

  const setFailedUploads = useCallback(
    (complaintId: string, items: PendingFailedUpload[]) => {
      setFailedByComplaint((prev) => {
        if (items.length === 0) {
          const next = { ...prev }
          delete next[complaintId]
          return next
        }
        return { ...prev, [complaintId]: items }
      })
    },
    [],
  )

  const removeFailedUpload = useCallback(
    (complaintId: string, uploadId: string) => {
      setFailedByComplaint((prev) => {
        const remaining = (prev[complaintId] ?? []).filter(
          (item) => item.id !== uploadId,
        )
        if (remaining.length === 0) {
          const next = { ...prev }
          delete next[complaintId]
          return next
        }
        return { ...prev, [complaintId]: remaining }
      })
    },
    [],
  )

  const clearFailedUploads = useCallback((complaintId: string) => {
    setFailedByComplaint((prev) => {
      if (!(complaintId in prev)) return prev
      const next = { ...prev }
      delete next[complaintId]
      return next
    })
  }, [])

  const value = useMemo<PendingUploadsContextValue>(
    () => ({
      getFailedUploads,
      setFailedUploads,
      removeFailedUpload,
      clearFailedUploads,
    }),
    [getFailedUploads, setFailedUploads, removeFailedUpload, clearFailedUploads],
  )

  return (
    <PendingUploadsContext.Provider value={value}>
      {children}
    </PendingUploadsContext.Provider>
  )
}

export function usePendingUploads(): PendingUploadsContextValue {
  const ctx = useContext(PendingUploadsContext)
  if (!ctx) {
    throw new Error('usePendingUploads must be used within a PendingUploadsProvider.')
  }
  return ctx
}
