import type { Socket } from 'socket.io-client'

export default async function sendOffer(
  pc: RTCPeerConnection,
  socket: Socket,
  peerId: string,
) {
  const offer = await pc.createOffer()
  await pc.setLocalDescription(offer)
  socket.emit('send_connection_offer', {
    offer: offer,
    peerId,
  })
}
