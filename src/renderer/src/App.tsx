import { useState, useEffect, useRef, useCallback } from 'react'

// ── Types ─────────────────────────────────────────────────────────────────────

interface PortInfo {
  path: string
  manufacturer?: string
  serialNumber?: string
}

interface FryQData {
  ph?: number
  fryq?: number
  status?: 'FRESH' | 'GOOD' | 'BAD'
  state: 'READING' | 'RESULT'
}

interface ConnectionState {
  connected: boolean
  path?: string
}

interface LogEntry {
  id: number
  timestamp: string
  ph: number
  fryq: number
  status: string
}

declare global {
  interface Window {
    electronAPI: {
      listPorts: () => Promise<PortInfo[]>
      connect: (path: string) => Promise<{ ok: boolean; path: string }>
      disconnect: () => Promise<{ ok: boolean }>
      onData: (cb: (data: FryQData) => void) => () => void
      onConnection: (cb: (state: ConnectionState) => void) => () => void
      onError: (cb: (err: { message: string }) => void) => () => void
    }
  }
}

// ── Helpers ───────────────────────────────────────────────────────────────────

function isArduinoPort(p: PortInfo): boolean {
  const path = (p.path ?? '').toLowerCase()
  const mfr  = (p.manufacturer ?? '').toLowerCase()
  return (
    path.includes('usbserial') ||
    path.includes('wchusbserial') ||
    path.includes('usbmodem') ||
    path.includes('ttyusb') ||
    mfr.includes('arduino') ||
    mfr.includes('wch') ||
    mfr.includes('ftdi')
  )
}

function fmtTime(d: Date): string {
  return d.toLocaleTimeString('en-US', { hour12: false })
}

function statusColor(status: string): string {
  if (status === 'FRESH') return '#22c55e'
  if (status === 'GOOD')  return '#f59e0b'
  return '#ef4444'
}

function fryqColor(fryq: number): string {
  if (fryq >= 85) return '#22c55e'
  if (fryq >= 45) return '#f59e0b'
  return '#ef4444'
}

// ── SVG Arc Gauge ─────────────────────────────────────────────────────────────
// 270° arc, start at 7:30 (225° from east), gap at the bottom center

const R = 56
const CX = 80
const CY = 76
const CIRC = 2 * Math.PI * R
const ARC_LENGTH = CIRC * 0.75   // 270°

function FryQGauge({ value }: { value: number }) {
  const fill  = (value / 100) * ARC_LENGTH
  const color = fryqColor(value)

  return (
    <svg viewBox="0 0 160 120" className="w-full max-w-[220px]" aria-label={`Fry-Q score ${value}`}>
      {/* Background track */}
      <circle
        cx={CX} cy={CY} r={R}
        fill="none"
        stroke="#1e293b"
        strokeWidth="13"
        strokeLinecap="round"
        strokeDasharray={`${ARC_LENGTH} ${CIRC}`}
        transform={`rotate(135 ${CX} ${CY})`}
      />
      {/* Value arc */}
      <circle
        cx={CX} cy={CY} r={R}
        fill="none"
        stroke={color}
        strokeWidth="13"
        strokeLinecap="round"
        strokeDasharray={`${fill} ${CIRC}`}
        transform={`rotate(135 ${CX} ${CY})`}
        className="gauge-arc"
        style={{ filter: `drop-shadow(0 0 6px ${color}88)` }}
      />
      {/* Center text */}
      <text x={CX} y={CY - 4} textAnchor="middle" fill="white" fontSize="26" fontWeight="700" fontFamily="system-ui">
        {value}
      </text>
      <text x={CX} y={CY + 16} textAnchor="middle" fill="#64748b" fontSize="10" fontFamily="system-ui" letterSpacing="1">
        FRY-Q
      </text>
    </svg>
  )
}

// ── Connection Panel ──────────────────────────────────────────────────────────

interface ConnectionPanelProps {
  ports: PortInfo[]
  selectedPort: string
  isConnected: boolean
  statusMsg: string
  demoMode: boolean
  onSelectPort: (p: string) => void
  onConnect: () => void
  onDisconnect: () => void
  onRefresh: () => void
  onDemoToggle: () => void
}

function ConnectionPanel({
  ports, selectedPort, isConnected, statusMsg, demoMode,
  onSelectPort, onConnect, onDisconnect, onRefresh, onDemoToggle
}: ConnectionPanelProps) {
  return (
    <div className="flex flex-wrap items-center gap-3 px-5 py-3 bg-slate-800 border-b border-slate-700 no-select">
      {/* Status dot */}
      <span
        className="w-3 h-3 rounded-full flex-shrink-0 transition-colors duration-300"
        style={{ backgroundColor: isConnected ? '#22c55e' : '#475569', boxShadow: isConnected ? '0 0 6px #22c55e' : 'none' }}
      />

      {/* Port selector */}
      <select
        value={selectedPort}
        onChange={e => onSelectPort(e.target.value)}
        disabled={isConnected || demoMode}
        className="bg-slate-700 border border-slate-600 text-slate-200 text-sm rounded px-2 py-1.5 min-w-[200px] disabled:opacity-40 focus:outline-none focus:ring-1 focus:ring-blue-500"
      >
        <option value="">— select port —</option>
        {ports.map(p => (
          <option key={p.path} value={p.path}>
            {isArduinoPort(p) ? '★ ' : ''}{p.path}
            {p.manufacturer ? ` (${p.manufacturer})` : ''}
          </option>
        ))}
      </select>

      {/* Refresh */}
      <button
        onClick={onRefresh}
        disabled={isConnected || demoMode}
        className="text-slate-400 hover:text-slate-200 disabled:opacity-30 transition-colors text-sm px-2 py-1 rounded border border-slate-600 hover:border-slate-500"
        title="Refresh port list"
      >
        ↺
      </button>

      {/* Connect / Disconnect */}
      {!isConnected ? (
        <button
          onClick={onConnect}
          disabled={!selectedPort || demoMode}
          className="px-4 py-1.5 rounded text-sm font-semibold bg-blue-600 hover:bg-blue-500 disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
        >
          Connect
        </button>
      ) : (
        <button
          onClick={onDisconnect}
          className="px-4 py-1.5 rounded text-sm font-semibold bg-slate-600 hover:bg-slate-500 transition-colors"
        >
          Disconnect
        </button>
      )}

      {/* Status message */}
      <span className="text-xs text-slate-400 flex-1 min-w-0 truncate">{statusMsg}</span>

      {/* Demo mode toggle */}
      <label className="flex items-center gap-2 cursor-pointer ml-auto flex-shrink-0">
        <span className="text-xs text-slate-400 font-medium">Demo</span>
        <div
          onClick={onDemoToggle}
          className={`relative w-10 h-5 rounded-full transition-colors cursor-pointer ${demoMode ? 'bg-amber-500' : 'bg-slate-600'}`}
        >
          <div className={`absolute top-0.5 w-4 h-4 rounded-full bg-white shadow transition-transform ${demoMode ? 'translate-x-5' : 'translate-x-0.5'}`} />
        </div>
      </label>
    </div>
  )
}

// ── Main Readout ──────────────────────────────────────────────────────────────

interface MainReadoutProps {
  data: FryQData | null
  demoMode: boolean
}

function MainReadout({ data, demoMode }: MainReadoutProps) {
  const isReading = !data || data.state === 'READING'
  const ph     = data?.ph     ?? null
  const fryq   = data?.fryq   ?? null
  const status = data?.status ?? null

  return (
    <div className="flex flex-col items-center justify-center gap-6 py-8 px-4 flex-1 min-h-0 no-select">
      {/* READING indicator */}
      {isReading && (
        <div className="flex items-center gap-3 reading-pulse">
          <div className="w-3 h-3 rounded-full bg-blue-400" />
          <span className="text-blue-300 text-lg font-semibold tracking-widest uppercase">
            Reading…
          </span>
        </div>
      )}

      {/* Main metrics row */}
      <div className="flex flex-wrap items-center justify-center gap-10">
        {/* pH value */}
        <div className="flex flex-col items-center gap-1">
          <span className="text-slate-400 text-xs font-semibold tracking-widest uppercase">pH</span>
          <span
            className="text-7xl font-black tabular-nums transition-all duration-700"
            style={{ color: status ? statusColor(status) : '#94a3b8' }}
          >
            {ph !== null ? ph.toFixed(2) : '—'}
          </span>
          <span className="text-slate-500 text-xs">potential of hydrogen</span>
        </div>

        {/* Gauge */}
        <div className="flex flex-col items-center gap-2">
          <span className="text-slate-400 text-xs font-semibold tracking-widest uppercase">Oil Health Index</span>
          <FryQGauge value={fryq ?? 0} />
        </div>

        {/* Status badge */}
        <div className="flex flex-col items-center gap-2">
          <span className="text-slate-400 text-xs font-semibold tracking-widest uppercase">Status</span>
          {status ? (
            <div
              className="px-8 py-4 rounded-xl text-3xl font-black tracking-wide transition-all duration-700 uppercase"
              style={{
                color: statusColor(status),
                backgroundColor: `${statusColor(status)}22`,
                border: `2px solid ${statusColor(status)}66`,
                boxShadow: `0 0 20px ${statusColor(status)}33`
              }}
            >
              {status}
            </div>
          ) : (
            <div className="px-8 py-4 rounded-xl text-3xl font-black tracking-wide text-slate-600 bg-slate-800 border-2 border-slate-700">
              —
            </div>
          )}
        </div>
      </div>

      {/* Classification legend */}
      <div className="flex gap-6 text-xs text-slate-500 mt-2">
        <span><span style={{ color: '#22c55e' }}>●</span> FRESH ≥ 85</span>
        <span><span style={{ color: '#f59e0b' }}>●</span> GOOD 45–84</span>
        <span><span style={{ color: '#ef4444' }}>●</span> BAD &lt; 45</span>
      </div>
    </div>
  )
}

// ── Log Panel ─────────────────────────────────────────────────────────────────

function LogPanel({ entries }: { entries: LogEntry[] }) {
  const tableRef = useRef<HTMLDivElement>(null)

  return (
    <div className="border-t border-slate-700 bg-slate-900/60 flex flex-col" style={{ maxHeight: '220px', minHeight: '120px' }}>
      <div className="px-4 py-2 text-xs font-semibold text-slate-500 uppercase tracking-widest border-b border-slate-800 flex-shrink-0">
        Reading Log — newest first
      </div>
      <div ref={tableRef} className="overflow-y-auto flex-1">
        {entries.length === 0 ? (
          <div className="px-4 py-4 text-sm text-slate-600 italic">No readings yet.</div>
        ) : (
          <table className="w-full text-sm text-slate-300 border-collapse">
            <thead className="sticky top-0 bg-slate-900 text-xs text-slate-500">
              <tr>
                <th className="px-4 py-1.5 text-left font-medium">Time</th>
                <th className="px-4 py-1.5 text-right font-medium">pH</th>
                <th className="px-4 py-1.5 text-right font-medium">Fry-Q</th>
                <th className="px-4 py-1.5 text-left font-medium">Status</th>
              </tr>
            </thead>
            <tbody>
              {entries.map(e => (
                <tr key={e.id} className="border-t border-slate-800/50 hover:bg-slate-800/40 transition-colors">
                  <td className="px-4 py-1.5 text-slate-500 tabular-nums">{e.timestamp}</td>
                  <td className="px-4 py-1.5 text-right tabular-nums font-mono">{e.ph.toFixed(2)}</td>
                  <td className="px-4 py-1.5 text-right tabular-nums font-mono font-semibold" style={{ color: fryqColor(e.fryq) }}>{e.fryq}</td>
                  <td className="px-4 py-1.5 font-semibold text-xs" style={{ color: statusColor(e.status) }}>{e.status}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  )
}

// ── Demo data sequence ────────────────────────────────────────────────────────

const DEMO_RESULTS: FryQData[] = [
  { ph: 7.00, fryq: 95, status: 'FRESH', state: 'RESULT' },
  { ph: 6.40, fryq: 72, status: 'GOOD',  state: 'RESULT' },
  { ph: 4.80, fryq: 28, status: 'BAD',   state: 'RESULT' }
]

// ── Root App ──────────────────────────────────────────────────────────────────

let logIdCounter = 0

export default function App() {
  const [ports, setPorts]               = useState<PortInfo[]>([])
  const [selectedPort, setSelectedPort] = useState('')
  const [isConnected, setIsConnected]   = useState(false)
  const [statusMsg, setStatusMsg]       = useState('Not connected')
  const [currentData, setCurrentData]   = useState<FryQData | null>(null)
  const [log, setLog]                   = useState<LogEntry[]>([])
  const [demoMode, setDemoMode]         = useState(false)
  const demoTimerRef  = useRef<ReturnType<typeof setTimeout> | null>(null)
  const demoIndexRef  = useRef(0)
  const demoPhaseRef  = useRef<'READING' | 'RESULT'>('READING')

  // ── Load ports on mount ─────────────────────────────────────────────────────
  const refreshPorts = useCallback(async () => {
    try {
      const list = await window.electronAPI.listPorts()
      setPorts(list)
      // Auto-select first Arduino-looking port if nothing selected
      setSelectedPort(prev => {
        if (prev) return prev
        const auto = list.find(isArduinoPort)
        return auto?.path ?? (list[0]?.path ?? '')
      })
    } catch {
      setStatusMsg('Could not list serial ports')
    }
  }, [])

  useEffect(() => {
    refreshPorts()
  }, [refreshPorts])

  // ── Subscribe to IPC events ─────────────────────────────────────────────────
  useEffect(() => {
    const unData = window.electronAPI.onData((data: FryQData) => {
      setCurrentData(data)
      if (data.state === 'RESULT' && data.ph != null && data.fryq != null && data.status) {
        const entry: LogEntry = {
          id: ++logIdCounter,
          timestamp: fmtTime(new Date()),
          ph: data.ph,
          fryq: data.fryq,
          status: data.status
        }
        setLog(prev => [entry, ...prev].slice(0, 100))
      }
    })

    const unConn = window.electronAPI.onConnection((state: ConnectionState) => {
      setIsConnected(state.connected)
      setStatusMsg(state.connected ? `Connected: ${state.path}` : 'Disconnected')
      if (!state.connected) setCurrentData(null)
    })

    const unErr = window.electronAPI.onError((err: { message: string }) => {
      setStatusMsg(`Error: ${err.message}`)
    })

    return () => { unData(); unConn(); unErr() }
  }, [])

  // ── Demo mode ───────────────────────────────────────────────────────────────
  useEffect(() => {
    if (!demoMode) {
      if (demoTimerRef.current) clearTimeout(demoTimerRef.current)
      demoTimerRef.current = null
      demoIndexRef.current = 0
      demoPhaseRef.current = 'READING'
      setCurrentData(null)
      setStatusMsg('Demo mode off')
      return
    }

    setStatusMsg('DEMO MODE — simulated data')

    function tick() {
      if (demoPhaseRef.current === 'READING') {
        setCurrentData({ state: 'READING' })
        demoPhaseRef.current = 'RESULT'
        demoTimerRef.current = setTimeout(tick, 20_000)
      } else {
        const result = DEMO_RESULTS[demoIndexRef.current % DEMO_RESULTS.length]
        setCurrentData(result)
        if (result.ph != null && result.fryq != null && result.status) {
          const entry: LogEntry = {
            id: ++logIdCounter,
            timestamp: fmtTime(new Date()),
            ph: result.ph,
            fryq: result.fryq,
            status: result.status
          }
          setLog(prev => [entry, ...prev].slice(0, 100))
        }
        demoIndexRef.current++
        demoPhaseRef.current = 'READING'
        demoTimerRef.current = setTimeout(tick, 15_000)
      }
    }

    tick()

    return () => {
      if (demoTimerRef.current) clearTimeout(demoTimerRef.current)
    }
  }, [demoMode])

  // ── Connect / Disconnect ────────────────────────────────────────────────────
  async function handleConnect() {
    if (!selectedPort) return
    setStatusMsg(`Connecting to ${selectedPort}…`)
    try {
      await window.electronAPI.connect(selectedPort)
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e)
      setStatusMsg(`Failed: ${msg}`)
    }
  }

  async function handleDisconnect() {
    setStatusMsg('Disconnecting…')
    await window.electronAPI.disconnect()
    setCurrentData(null)
  }

  function handleDemoToggle() {
    if (isConnected) return  // don't enable demo while connected
    setDemoMode(prev => !prev)
    setLog([])
  }

  return (
    <div className="flex flex-col h-screen bg-slate-900 text-slate-100 overflow-hidden">
      {/* ── Demo banner ─────────────────────────────────────────────────── */}
      {demoMode && (
        <div className="flex items-center justify-center gap-2 bg-amber-500/20 border-b border-amber-500/40 py-1.5 text-amber-400 text-xs font-bold tracking-widest uppercase no-select">
          <span>⚠</span>
          <span>DEMO MODE — Simulated data only. Not connected to a real sensor.</span>
          <span>⚠</span>
        </div>
      )}

      {/* ── Header ──────────────────────────────────────────────────────── */}
      <header className="flex items-center gap-3 px-5 py-3 bg-slate-800/80 border-b border-slate-700 no-select">
        <div className="flex flex-col">
          <span className="text-lg font-black tracking-tight text-white">
            🍟 Fry-Q Monitor
          </span>
          <span className="text-xs text-slate-500">Fryer Oil Health System</span>
        </div>
      </header>

      {/* ── Connection panel ─────────────────────────────────────────────── */}
      <ConnectionPanel
        ports={ports}
        selectedPort={selectedPort}
        isConnected={isConnected}
        statusMsg={statusMsg}
        demoMode={demoMode}
        onSelectPort={setSelectedPort}
        onConnect={handleConnect}
        onDisconnect={handleDisconnect}
        onRefresh={refreshPorts}
        onDemoToggle={handleDemoToggle}
      />

      {/* ── Main readout ──────────────────────────────────────────────────── */}
      <MainReadout data={currentData} demoMode={demoMode} />

      {/* ── Log ───────────────────────────────────────────────────────────── */}
      <LogPanel entries={log} />
    </div>
  )
}
