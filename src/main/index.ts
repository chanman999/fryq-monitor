import { app, BrowserWindow, ipcMain, shell } from 'electron'
import { join } from 'path'
import { electronApp, is } from '@electron-toolkit/utils'
import { SerialPort } from 'serialport'
import { ReadlineParser } from '@serialport/parser-readline'

let mainWindow: BrowserWindow | null = null
let activePort: SerialPort | null = null

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 900,
    minHeight: 600,
    show: false,
    autoHideMenuBar: true,
    backgroundColor: '#0f172a',
    title: 'Fry-Q Monitor',
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: false,
      contextIsolation: true,
      nodeIntegration: false
    }
  })

  mainWindow.on('ready-to-show', () => {
    mainWindow!.show()
  })

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url)
    return { action: 'deny' }
  })

  if (is.dev && process.env['ELECTRON_RENDERER_URL']) {
    mainWindow.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

app.whenReady().then(() => {
  electronApp.setAppUserModelId('com.fryq.monitor')

  createWindow()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  if (activePort?.isOpen) activePort.close()
  if (process.platform !== 'darwin') app.quit()
})

// ── IPC: list available serial ports ─────────────────────────────────────────
ipcMain.handle('serial:list-ports', async () => {
  try {
    return await SerialPort.list()
  } catch (err) {
    return []
  }
})

// ── IPC: connect to a port ────────────────────────────────────────────────────
ipcMain.handle('serial:connect', async (_event, path: string) => {
  // Close any existing connection first
  if (activePort?.isOpen) {
    await new Promise<void>((resolve) => activePort!.close(() => resolve()))
    activePort = null
  }

  return new Promise((resolve, reject) => {
    const port = new SerialPort({ path, baudRate: 9600 }, (err) => {
      if (err) {
        reject(new Error(err.message))
        return
      }

      activePort = port

      const parser = port.pipe(new ReadlineParser({ delimiter: '\n' }))

      parser.on('data', (line: string) => {
        const trimmed = line.trim()
        if (!trimmed) return
        try {
          const data = JSON.parse(trimmed)
          mainWindow?.webContents.send('fryq:data', data)
        } catch {
          // silently ignore malformed lines
        }
      })

      port.on('error', (portErr) => {
        mainWindow?.webContents.send('fryq:error', { message: portErr.message })
      })

      port.on('close', () => {
        activePort = null
        mainWindow?.webContents.send('fryq:connection', { connected: false })
      })

      mainWindow?.webContents.send('fryq:connection', { connected: true, path })
      resolve({ ok: true, path })
    })
  })
})

// ── IPC: disconnect ───────────────────────────────────────────────────────────
ipcMain.handle('serial:disconnect', async () => {
  if (activePort?.isOpen) {
    await new Promise<void>((resolve) => activePort!.close(() => resolve()))
  }
  activePort = null
  return { ok: true }
})
