import { io, type Socket } from 'socket.io-client';

let socket: Socket | null = null;

export function getSocket(): Socket | null {
  return socket;
}

export function createSocket(serverUrl: string): Socket {
  if (socket) return socket;

  socket = io(serverUrl, {
    transports:            ['websocket', 'polling'],
    reconnection:          true,
    reconnectionAttempts:  Infinity,
    reconnectionDelay:     1000,
    reconnectionDelayMax:  5000,
    timeout:               20000,
    autoConnect:           false,
  });

  return socket;
}

export function destroySocket(): void {
  socket?.disconnect();
  socket = null;
}
