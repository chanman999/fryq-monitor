import { contextBridge, ipcRenderer } from 'electron'
import type { IpcRendererEvent } from 'electron'

export type PortInfo = {
  path: string
  manufacturer?: string
  serialNumber?: string
  pnpId?: string
  locationId?: string
  vendorId?: string
  productId?: string
}

export type FryQData = {
  ph?: number
  fryq?: number
  status?: 'FRESH' | 'GOOD' | 'BAD'
  state: 'READING' | 'RESULT'
}

export type ConnectionState = {
  connected: boolean
  path?: string
}

export type SerialError = {
  message: string
}

contextBridge.exposeInMainWorld('electronAPI', {
  listPorts: (): Promise<PortInfo[]> =>
    ipcRenderer.invoke('serial:list-ports'),

  connect: (path: string): Promise<{ ok: boolean; path: string }> =>
    ipcRenderer.invoke('serial:connect', path),

  disconnect: (): Promise<{ ok: boolean }> =>
    ipcRenderer.invoke('serial:disconnect'),

  onData: (callback: (data: FryQData) => void): (() => void) => {
    const handler = (_: IpcRendererEvent, data: FryQData) => callback(data)
    ipcRenderer.on('fryq:data', handler)
    return () => ipcRenderer.removeListener('fryq:data', handler)
  },

  onConnection: (callback: (state: ConnectionState) => void): (() => void) => {
    const handler = (_: IpcRendererEvent, state: ConnectionState) => callback(state)
    ipcRenderer.on('fryq:connection', handler)
    return () => ipcRenderer.removeListener('fryq:connection', handler)
  },

  onError: (callback: (error: SerialError) => void): (() => void) => {
    const handler = (_: IpcRendererEvent, error: SerialError) => callback(error)
    ipcRenderer.on('fryq:error', handler)
    return () => ipcRenderer.removeListener('fryq:error', handler)
  }
})
