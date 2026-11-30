const TRANSFER_DIR = 'transfers'
const STORAGE_LOCK = 'mandator-transfer-storage'
let ready: Promise<void> | undefined

// Clean abandoned files only when no other live tab is using this directory.
// Await the shared lock before creating or reading files. The browser releases
// it when the document is destroyed, including after a tab crash.
export function prepareTransferStorage(): Promise<void> {
  if (!navigator.locks) return Promise.resolve()
  if (ready) return ready
  ready = new Promise<void>((resolve, reject) => {
    navigator.locks
      .request(STORAGE_LOCK, { ifAvailable: true }, async (lock) => {
        if (lock) await clearAllTransfers()
      })
      .then(() =>
        navigator.locks.request(STORAGE_LOCK, { mode: 'shared' }, () => {
          resolve()
          return new Promise<void>(() => {})
        }),
      )
      .catch(reject)
  })
  return ready
}

async function getTransferDir(): Promise<FileSystemDirectoryHandle> {
  await prepareTransferStorage()
  const root = await navigator.storage.getDirectory()
  return root.getDirectoryHandle(TRANSFER_DIR, { create: true })
}

export async function createTransferFile(
  fileId: string,
): Promise<FileSystemWritableFileStream> {
  const dir = await getTransferDir()
  const handle = await dir.getFileHandle(fileId, { create: true })
  return handle.createWritable()
}

export async function getTransferFile(fileId: string): Promise<File> {
  const dir = await getTransferDir()
  const handle = await dir.getFileHandle(fileId)
  return handle.getFile()
}

export async function deleteTransferFile(fileId: string): Promise<void> {
  try {
    const dir = await getTransferDir()
    await dir.removeEntry(fileId)
  } catch {
    // File may already be deleted
  }
}

async function clearAllTransfers(): Promise<void> {
  try {
    const root = await navigator.storage.getDirectory()
    await root.removeEntry(TRANSFER_DIR, { recursive: true })
  } catch {
    // Directory may not exist
  }
}

export function isOpfsSupported(): boolean {
  return 'storage' in navigator && 'getDirectory' in navigator.storage
}
