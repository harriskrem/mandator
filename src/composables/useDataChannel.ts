import { shallowRef, watch } from 'vue'
import { DATA_CHANNEL_CONFIG, DATA_CHANNEL_LABEL } from '@/config/constants'
import { usePeerStore } from '@/store/peerStore'

export function useDataChannel() {
  const peerStore = usePeerStore()

  function createChannel(pc: RTCPeerConnection) {
    const dc = pc.createDataChannel(DATA_CHANNEL_LABEL, DATA_CHANNEL_CONFIG)
    dc.binaryType = 'arraybuffer'
    function updateStatus(status: 'open' | 'closed') {
      if (peerStore.pc === pc) peerStore.setDataChannelStatus(status)
    }
    dc.addEventListener('open', () => updateStatus('open'))
    dc.addEventListener('close', () => updateStatus('closed'))
    dc.addEventListener('error', () => updateStatus('closed'))
    return dc
  }

  const dataChannel = shallowRef(createChannel(peerStore.pc))

  watch(
    () => peerStore.pc,
    (newPc) => {
      dataChannel.value = createChannel(newPc)
    },
  )

  return { dataChannel }
}
