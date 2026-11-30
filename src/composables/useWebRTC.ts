import { computed, nextTick } from 'vue'
import { sendOffer } from '@/services/webrtc'
import { usePeerStore } from '@/store/peerStore'
import { useSocketStore } from '@/store/socketStore'
import { useToastStore } from '@/store/toastStore'
import { useDataChannel } from './useDataChannel'
import { useFileTransfer } from './useFileTransfer'
import { useIceNegotiation } from './useIceNegotiation'

export function useWebRTC() {
  const peerStore = usePeerStore()
  const socketStore = useSocketStore()
  const toastStore = useToastStore()

  const pc = computed(() => peerStore.pc)
  const remoteId = computed(() => peerStore.remoteId)
  const socket = computed(() => socketStore.getSocket)

  useIceNegotiation()
  const { dataChannel } = useDataChannel()
  const { filesToSend, sending, sendFiles } = useFileTransfer(dataChannel)

  function checkPeer(peerId: string): Promise<boolean> {
    return new Promise((resolve) => {
      const s = socket.value
      if (!s) {
        resolve(false)
        return
      }
      const timeout = setTimeout(() => resolve(false), 5000)
      s.emit('check_peer', { peerId }, ({ exists }: { exists: boolean }) => {
        clearTimeout(timeout)
        resolve(exists)
      })
    })
  }

  const handleSend = async () => {
    const peerId = remoteId.value
    if (!peerId || sending.value) return
    const state = pc.value.iceConnectionState
    if (
      ['closed', 'failed', 'disconnected'].includes(state) ||
      (peerStore.connectionPeerId && dataChannel.value.readyState === 'closed')
    ) {
      peerStore.resetPeerConnection()
    }

    // Let the data-channel watcher install the channel for a replacement connection.
    await nextTick()
    if (remoteId.value !== peerId) return
    const connection = pc.value
    const dc = dataChannel.value
    if (peerStore.connectionPeerId === peerId && dc.readyState === 'open') {
      await sendFiles(connection, dc, peerId)
      return
    }
    if (
      peerStore.connectionPeerId === peerId &&
      dc.readyState === 'connecting'
    ) {
      dc.addEventListener('open', () => sendFiles(connection, dc, peerId), {
        once: true,
      })
      return
    }
    if (peerStore.connectionStatus === 'connecting') return
    peerStore.connectionPeerId = peerId
    peerStore.setConnectionStatus('connecting')
    try {
      const online = await checkPeer(peerId)
      if (connection !== pc.value || peerId !== remoteId.value) return
      if (!online) throw new Error('Peer is not online')
      const timeout = setTimeout(() => {
        if (connection !== pc.value || dc.readyState === 'open') return
        peerStore.resetPeerConnection()
        peerStore.setConnectionError('Peer connection timed out')
        toastStore.addToast('Peer connection timed out', 'error')
      }, 60_000)
      dc.addEventListener(
        'open',
        () => {
          clearTimeout(timeout)
          sendFiles(connection, dc, peerId)
        },
        { once: true },
      )
      await sendOffer(connection, socket.value, peerId)
    } catch (error) {
      if (connection !== pc.value) return
      const message =
        error instanceof Error ? error.message : 'Could not connect to peer'
      peerStore.resetPeerConnection()
      peerStore.setConnectionError(message)
      toastStore.addToast(message, 'error')
    }
  }

  return {
    pc,
    remoteId,
    socket,
    filesToSend,
    sending,
    dataChannel,
    handleSend,
  }
}
