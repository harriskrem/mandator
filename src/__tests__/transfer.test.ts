import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useWebRTC } from '@/composables/useWebRTC'
import receiveChunk from '@/services/webrtc/receiveChunk'
import sendChunks from '@/services/webrtc/sendChunks'
import { useDataStore } from '@/store/dataStore'
import { usePeerStore } from '@/store/peerStore'
import ReceivePanel from '@/views/home/components/ReceivePanel.vue'

class Channel extends EventTarget {
  readyState = 'open'
  bufferedAmount = 0
  partner!: Channel
  onmessage?: (event: MessageEvent) => void

  send(data: string | Uint8Array) {
    const payload =
      typeof data === 'string' ? data : new Uint8Array(data).buffer
    const event = new MessageEvent('message', { data: payload })
    queueMicrotask(() => {
      this.partner.dispatchEvent(event)
    })
  }
}

function setup() {
  const local = new Channel()
  const remote = new Channel()
  local.partner = remote
  remote.partner = local

  const receiverPinia = createPinia()
  setActivePinia(receiverPinia)
  const receiver = useDataStore()
  receiveChunk({ channel: remote } as unknown as RTCDataChannelEvent)
  const senderPinia = createPinia()
  setActivePinia(senderPinia)
  const sender = useDataStore()
  const pc = { sctp: { maxMessageSize: 128 } } as RTCPeerConnection
  const send = () => {
    setActivePinia(senderPinia)
    return sendChunks(
      sender.filesToSend,
      pc,
      local as unknown as RTCDataChannel,
    )
  }
  return { receiver, receiverPinia, sender, local, remote, send }
}

afterEach(() => vi.restoreAllMocks())

describe('receiver-confirmed transfers', () => {
  it('waits for verification before completing each file, including empty files', async () => {
    const { sender, receiver, receiverPinia, send } = setup()
    sender.setFileToSend('first', new File([new Uint8Array(2048)], 'many.bin'))
    sender.setFileToSend('second', new File([], 'empty.txt'))
    const verify = receiver.verifyFileIntegrity
    let release!: () => void
    const paused = new Promise<void>((resolve) => {
      release = resolve
    })
    vi.spyOn(receiver, 'verifyFileIntegrity').mockImplementationOnce(
      async (id) => {
        await paused
        return verify(id)
      },
    )
    const batch = send()
    await vi.waitFor(() =>
      expect(receiver.verifyFileIntegrity).toHaveBeenCalled(),
    )
    expect(sender.filesToSend.first.sent).toBe(false)
    expect(sender.sendComplete).toBe(false)
    expect(Object.keys(receiver.filesToReceive)).toHaveLength(1)
    release()
    await batch
    expect(sender.sendComplete).toBe(true)
    expect(sender.filesToSend.second.sent).toBe(true)
    expect(
      Object.values(receiver.filesToReceive).map((file) => file.verified),
    ).toEqual([true, true])
    const wrapper = mount(ReceivePanel, {
      props: { clientId: 'local' },
      global: { plugins: [receiverPinia], stubs: { ModalScanQr: true } },
    })
    expect(
      wrapper.find('button[aria-label="Download empty.txt"]').exists(),
    ).toBe(true)
    wrapper.unmount()
  })

  it.each([
    'setFileDescription',
    'setReceivedChunks',
    'finalizeReceive',
    'verifyFileIntegrity',
  ] as const)('reports receiver failure during %s and allows a retry', async (method) => {
    const { sender, receiver, send } = setup()
    sender.setFileToSend('file', new File(['hello'], 'file.txt'))
    vi.spyOn(receiver, method).mockRejectedValueOnce(
      new Error('Storage failed'),
    )
    await send()
    expect(sender.transferError?.message).toBe('Storage failed')
    expect(sender.filesToSend.file.sent).toBe(false)
    expect(sender.sendComplete).toBe(false)
    await send()
    expect(sender.sendComplete).toBe(true)
    expect(sender.transferError).toBeNull()
  })

  it('rejects a same-size file with different contents', async () => {
    const { receiver, sender, send } = setup()
    const write = receiver.setReceivedChunks
    vi.spyOn(receiver, 'setReceivedChunks').mockImplementation((chunk, id) =>
      write(new Uint8Array((chunk as ArrayBuffer).byteLength).buffer, id),
    )
    sender.setFileToSend('f', new File(['hello'], 'file.txt'))
    await send()
    expect(sender.transferError?.message).toMatch(/SHA-256/)
    expect(sender.filesToSend.f.sent).toBe(false)
    expect(Object.values(receiver.filesToReceive)[0].verified).toBe(false)
  })

  it('stops when the channel closes during backpressure', async () => {
    const { local, sender, send } = setup()
    sender.setFileToSend('f', new File(['hello'], 'file.txt'))
    local.bufferedAmount = 9 * 1024 * 1024
    const writes = vi.spyOn(local, 'send')
    const batch = send()
    await vi.waitFor(() => expect(writes).toHaveBeenCalledTimes(2))
    local.readyState = 'closed'
    local.dispatchEvent(new Event('close'))
    await batch
    expect(sender.transferError?.message).toContain('closed')
    expect(sender.filesToSend.f.sent).toBe(false)
  })

  it('times out without falsely confirming an older receiver', async () => {
    vi.useFakeTimers()
    try {
      const { sender, remote, send } = setup()
      vi.spyOn(remote, 'send').mockImplementation(() => {})
      sender.setFileToSend('f', new File(['x'], 'file.txt'))
      const batch = send()
      await vi.waitFor(() => expect(remote.send).toHaveBeenCalled())
      await vi.advanceTimersByTimeAsync(5 * 60 * 1000)
      await batch
      expect(sender.transferError?.message).toContain('confirmation timed out')
      expect(sender.filesToSend.f.sent).toBe(false)
    } finally {
      vi.useRealTimers()
    }
  })

  it('sends a second file on a completed ICE connection and serializes repeat clicks', async () => {
    const { sender, local } = setup()
    const peer = usePeerStore()
    vi.spyOn(peer.pc, 'createDataChannel').mockReturnValue(
      local as unknown as RTCDataChannel,
    )
    Object.assign(peer.pc, { iceConnectionState: 'completed' })
    peer.setRemoteId('receiver')
    peer.connectionPeerId = 'receiver'
    const rtc = useWebRTC()
    sender.setFileToSend('first', new File(['a'], 'a.txt'))
    await rtc.handleSend()
    sender.setFileToSend('second', new File(['b'], 'b.txt'))
    const writes = vi.spyOn(local, 'send')
    await Promise.all([rtc.handleSend(), rtc.handleSend()])
    expect(
      writes.mock.calls.filter(
        ([data]) =>
          typeof data === 'string' && JSON.parse(data).type === 'description',
      ),
    ).toHaveLength(1)
    expect(sender.filesToSend.second.sent).toBe(true)
  })

  it('replaces the previous connection on a recipient change and ignores its late open', async () => {
    const { sender, local } = setup()
    const peer = usePeerStore()
    vi.spyOn(peer.pc, 'createDataChannel').mockReturnValue(
      local as unknown as RTCDataChannel,
    )
    peer.setRemoteId('first')
    peer.connectionPeerId = 'first'
    local.readyState = 'connecting'
    const oldPc = peer.pc
    const rtc = useWebRTC()
    sender.setFileToSend('f', new File(['hello'], 'file.txt'))
    await rtc.handleSend()
    peer.setRemoteId('second')
    const writes = vi.spyOn(local, 'send')
    local.dispatchEvent(new Event('open'))
    expect(oldPc.close).toHaveBeenCalled()
    expect(peer.pc).not.toBe(oldPc)
    expect(writes).not.toHaveBeenCalled()
    expect(sender.filesToSend.f.sent).toBe(false)
  })
})
