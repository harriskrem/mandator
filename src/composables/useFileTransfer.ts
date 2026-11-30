import { computed, ref, type ShallowRef, watch } from 'vue'
import { receiveChunk, sendChunks } from '@/services/webrtc'
import { useDataStore } from '@/store/dataStore'
import { usePeerStore } from '@/store/peerStore'

export function useFileTransfer(dataChannel: ShallowRef<RTCDataChannel>) {
  const peerStore = usePeerStore()
  const dataStore = useDataStore()
  const filesToSend = computed(() => dataStore.filesToSend)
  const sending = ref(false)

  watch(
    () => peerStore.pc,
    (pc) => {
      pc.addEventListener('datachannel', receiveChunk)
    },
    { immediate: true, flush: 'sync' },
  )

  // Only an explicit send for this peer may start the queue when the channel opens.
  async function sendFiles(
    pc: RTCPeerConnection,
    dc: RTCDataChannel,
    peerId: string,
  ) {
    if (
      sending.value ||
      pc !== peerStore.pc ||
      dc !== dataChannel.value ||
      peerId !== peerStore.connectionPeerId ||
      peerId !== peerStore.remoteId
    )
      return
    sending.value = true
    try {
      await sendChunks(filesToSend.value, pc, dc)
    } finally {
      sending.value = false
    }
  }

  return { filesToSend, sending, sendFiles }
}
