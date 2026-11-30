import { useDataStore } from '@/store/dataStore'
import { useToastStore } from '@/store/toastStore'
import type { FileDescription } from '@/types/FileDescription'

export default function receiveChunk(ev: RTCDataChannelEvent) {
  const dc = ev.channel
  const dataStore = useDataStore()
  const toastStore = useToastStore()
  let currentFileId: string | null = null
  let lastProgressTime = 0
  let writeQueue = Promise.resolve()

  async function fail(message: string) {
    const id = currentFileId
    if (!id) return
    currentFileId = null
    toastStore.addToast(message, 'error')
    try {
      if (dc.readyState === 'open')
        dc.send(JSON.stringify({ type: 'failed', id, message }))
    } catch {
      // A simultaneous disconnect also ends the sender's confirmation wait.
    }
    await dataStore.abortReceive(id)
  }

  async function handleMessage(event: MessageEvent) {
    try {
      if (typeof event.data !== 'string') {
        if (!currentFileId) return
        await dataStore.setReceivedChunks(event.data, currentFileId)
        const now = performance.now()
        if (now - lastProgressTime >= 250 && dc.readyState === 'open') {
          const progress = dataStore.filesToReceive[currentFileId]?.progress
          dc.send(
            JSON.stringify({ type: 'progress', id: currentFileId, progress }),
          )
          lastProgressTime = now
        }
        return
      }

      const msg = JSON.parse(event.data)
      if (msg.type === 'description') {
        if (currentFileId) await fail('Previous file was interrupted')
        currentFileId = msg.id
        lastProgressTime = 0
        await dataStore.setFileDescription(msg as FileDescription)
        toastStore.addToast(`Receiving ${msg.filename}`, 'info')
      } else if (
        msg.type === 'complete' &&
        currentFileId &&
        msg.id === currentFileId
      ) {
        const id = currentFileId
        const file = dataStore.filesToReceive[id]
        if (!file || file.progress !== file.size)
          throw new Error('Received file size mismatch')
        if (msg.hash) dataStore.setFileHash(id, msg.hash)
        await dataStore.finalizeReceive(id)
        const reportVerification = () => {
          const now = performance.now()
          if (dc.readyState === 'open' && now - lastProgressTime >= 10_000) {
            dc.send(JSON.stringify({ type: 'verifying', id }))
            lastProgressTime = now
          }
        }
        if (!(await dataStore.verifyFileIntegrity(id, reportVerification)))
          throw new Error('SHA-256 verification failed')
        currentFileId = null
        toastStore.addToast(`${file.filename} received and verified`, 'success')
        if (dc.readyState === 'open') {
          dc.send(
            JSON.stringify({
              type: 'verified',
              id,
              hash: file.hash,
              size: file.size,
            }),
          )
        }
      }
    } catch (error) {
      await fail(
        error instanceof Error
          ? error.message
          : 'Receiver could not store the file',
      )
    }
  }

  dc.onmessage = (event) => {
    writeQueue = writeQueue.then(() => handleMessage(event))
  }
  dc.addEventListener('close', () => {
    writeQueue = writeQueue.then(() =>
      fail('Data channel closed during transfer'),
    )
  })
}
