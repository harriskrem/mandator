import { createSHA256 } from 'hash-wasm'
import { v4 as uuidv4 } from 'uuid'
import { MAX_CHUNK_SIZE } from '@/config/constants'
import { useDataStore } from '@/store/dataStore'
import { useToastStore } from '@/store/toastStore'
import type { SendFile } from '@/types/SendFile'

const CONFIRMATION_TIMEOUT = 5 * 60 * 1000

// A receiver failure or channel close must also wake a sender waiting for buffer space.
function waitForEvent(target: EventTarget, event: string, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    signal.throwIfAborted()
    const cleanup = () => {
      target.removeEventListener(event, done)
      signal.removeEventListener('abort', failed)
    }
    const done = () => {
      cleanup()
      resolve()
    }
    const failed = () => {
      cleanup()
      reject(signal.reason)
    }
    target.addEventListener(event, done)
    signal.addEventListener('abort', failed)
  })
}

async function sendFile(
  fileId: string,
  file: File,
  dc: RTCDataChannel,
  maxMessage: number,
) {
  const dataStore = useDataStore()
  // Each retry gets its own receipt, even if a previous attempt timed out.
  const id = uuidv4()
  const controller = new AbortController()
  const { signal } = controller
  const receipt = new EventTarget()
  let verified = false
  let expectedHash: string | undefined
  let timer: ReturnType<typeof setTimeout> | undefined

  function renewConfirmationTimeout() {
    clearTimeout(timer)
    timer = setTimeout(
      () =>
        controller.abort(
          new Error(
            'Receiver confirmation timed out. Check whether the receiver has the file. Both peers need the updated app.',
          ),
        ),
      CONFIRMATION_TIMEOUT,
    )
  }

  const closed = () =>
    controller.abort(new Error('Data channel closed during transfer'))
  const onMessage = (event: MessageEvent) => {
    if (typeof event.data !== 'string') return
    let msg: Record<string, unknown>
    try {
      msg = JSON.parse(event.data)
    } catch {
      return
    }
    if (msg?.id !== id) return
    if (msg.type === 'progress' && typeof msg.progress === 'number') {
      if (timer) renewConfirmationTimeout()
      dataStore.setDataSentProgress({ id: fileId, progress: msg.progress })
    } else if (msg.type === 'verifying') {
      if (timer) renewConfirmationTimeout()
    } else if (msg.type === 'failed') {
      controller.abort(
        new Error(
          typeof msg.message === 'string'
            ? msg.message
            : 'Receiver could not store the file',
        ),
      )
    } else if (
      msg.type === 'verified' &&
      expectedHash &&
      msg.hash === expectedHash &&
      msg.size === file.size
    ) {
      verified = true
      receipt.dispatchEvent(new Event('verified'))
    }
  }
  const reader = file.stream().getReader()
  dc.addEventListener('message', onMessage)
  dc.addEventListener('close', closed)
  dc.addEventListener('error', closed)
  try {
    if (dc.readyState !== 'open') throw new Error('Data channel is closed')
    dc.send(
      JSON.stringify({
        type: 'description',
        id,
        filename: file.name,
        size: file.size,
      }),
    )
    const hasher = await createSHA256()
    let totalChunks = 0
    for (;;) {
      signal.throwIfAborted()
      const { value, done } = await reader.read()
      if (done) break
      hasher.update(value)
      for (let offset = 0; offset < value.length; offset += maxMessage) {
        signal.throwIfAborted()
        dc.send(value.subarray(offset, offset + maxMessage))
        totalChunks++
        if (dc.bufferedAmount > 8 * 1024 * 1024) {
          await waitForEvent(dc, 'bufferedamountlow', signal)
        }
      }
    }

    signal.throwIfAborted()
    expectedHash = hasher.digest('hex')
    dc.send(
      JSON.stringify({ type: 'complete', id, totalChunks, hash: expectedHash }),
    )
    renewConfirmationTimeout()
    if (!verified) await waitForEvent(receipt, 'verified', signal)
    dataStore.setDataSentProgress({ id: fileId, progress: file.size })
  } finally {
    clearTimeout(timer)
    dc.removeEventListener('message', onMessage)
    dc.removeEventListener('close', closed)
    dc.removeEventListener('error', closed)
    await reader.cancel().catch(() => {})
    reader.releaseLock()
  }
}

export default async function sendChunks(
  filesToSend: Record<string, SendFile>,
  pc: RTCPeerConnection,
  dc: RTCDataChannel,
) {
  const queue = Object.entries(filesToSend).filter(([, entry]) => !entry.sent)
  if (!queue.length) return
  const dataStore = useDataStore()
  const toastStore = useToastStore()
  const maxMessage = Math.min(
    pc.sctp?.maxMessageSize || MAX_CHUNK_SIZE,
    MAX_CHUNK_SIZE,
  )
  dc.bufferedAmountLowThreshold = 1024 * 1024
  dataStore.setSendComplete(false)
  dataStore.clearTransferError()

  for (const [id, { file }] of queue) {
    dataStore.setSendFileId(id)
    dataStore.setDataSentProgress({ id, progress: 0 })
    toastStore.addToast(`Sending ${file.name}`, 'info')
    try {
      await sendFile(id, file, dc, maxMessage)
      dataStore.markFileAsSent(id)
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'File transfer failed'
      dataStore.setTransferError(id, message)
      toastStore.addToast(message, 'error')
      return
    }
  }
  dataStore.setSendComplete(true)
  toastStore.addToast('Transfer complete', 'success')
}
