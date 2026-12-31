import { useEffect, useRef, useState } from 'react'

const N = 32, CELL = 16, SCALE_MAX = 8
const BLOCKS = [
  { row: 6, col: 6, height: 8, width: 9, ma: 12 },
  { row: 18, col: 17, height: 9, width: 9, ma: 9 },
]
const grid = (ticks) => ticks.flatMap((r) => ticks.map((c) => [r, c]))
const ORIGINAL = grid([0, 8, 16, 24])
const CENTERED = grid([4, 12, 20, 28])
const MOVED = ORIGINAL.map(([r, c]) => (r === 8 && c === 16 ? [11, 12] : [r, c]))

const SCENES = ['Meet the chip', 'Where it suffers', 'Move the power', 'The trade-off', "What's next"]

const BEATS = [
  { scene: 0, secs: 6, bumps: ORIGINAL, point: [8, 8], label: 'Power bump',
    text: 'A computer chip seen from above. Blue dots supply power.' },
  { scene: 0, secs: 6, bumps: ORIGINAL, point: [9, 7], label: 'Busy block',
    text: 'Dashed boxes are the busy circuits that use the most.' },
  { scene: 1, secs: 7, bumps: ORIGINAL, heat: true, point: [11, 11], label: 'Worst spot',
    text: 'Wires resist, so voltage is lost on the way. Worst spot: heavy use, some distance from power.' },
  { scene: 1, secs: 7, bumps: ORIGINAL, heat: true, point: [29, 29], label: 'Corner',
    text: "This corner uses little, but it's far from power and near a busy block." },
  { scene: 2, secs: 4, bumps: ORIGINAL, heat: true, point: [8, 16], label: 'Move this one',
    text: 'Experiment: move one power bump toward the worst spot.' },
  { scene: 2, secs: 4, bumps: MOVED, heat: true, point: [11, 12], label: 'Moved here',
    text: 'With power right beside it, the worst loss falls from 6.87 to 6.57 mV.' },
  { scene: 2, secs: 4, bumps: MOVED, heat: true, point: [21, 21], label: 'New worst spot',
    text: 'Now the lower block is the worst.' },
  { scene: 3, secs: 4, bumps: ORIGINAL, heat: true,
    text: 'Start again. What if all the bumps are centered evenly?' },
  { scene: 3, secs: 8, bumps: CENTERED, heat: true, point: [9, 9], label: 'Worst spot',
    text: 'Average improves (3.07 to 2.43 mV), but the worst spot rises (6.87 to 7.17 mV). "Better" depends on what you measure.' },
  { scene: 4, secs: 10, bumps: CENTERED, heat: true, compare: true,
    text: 'Next: search many layouts automatically, then test whether AI can speed that up.' },
]

const STOPS = [[0, 0, 4], [66, 10, 104], [147, 38, 103], [221, 81, 58], [252, 165, 10], [252, 255, 164]]
function color(mv) {
  const x = Math.min(Math.max(mv / SCALE_MAX, 0), 1) * (STOPS.length - 1)
  const i = Math.min(Math.floor(x), STOPS.length - 2)
  return `rgb(${STOPS[i].map((a, k) => Math.round(a + (STOPS[i + 1][k] - a) * (x - i)))})`
}

async function solve(bumps, signal) {
  const res = await fetch('/api/solve', {
    method: 'POST', signal,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ bumps, blocks: BLOCKS }),
  })
  if (!res.ok) throw new Error()
  return res.json()
}

function Pointer({ point: [r, c], label }) {
  const dx = c < N / 2 ? 1 : -1
  const dy = r < N / 2 ? 1 : -1
  return (
    <g className="pointer" style={{ transform: `translate(${(c + 0.5) * CELL}px, ${(r + 0.5) * CELL}px)` }}>
      <path d={`M${dx * 58} ${dy * 58}L${dx * 14} ${dy * 14}M${dx * 14} ${dy * 32}L${dx * 14} ${dy * 14}L${dx * 32} ${dy * 14}`} />
      <text x={dx * 58} y={dy * 58 + (dy > 0 ? 18 : -8)} textAnchor="middle">{label}</text>
    </g>
  )
}

function Chip({ bumps, drop, heat, children, ...handlers }) {
  return (
    <svg viewBox={`0 0 ${N * CELL} ${N * CELL}`} {...handlers}>
      {drop?.map((row, r) => row.map((mv, c) => (
        <rect key={`${r}-${c}`} className="cell" x={c * CELL} y={r * CELL} width={CELL} height={CELL}
          style={{ fill: heat ? color(mv) : '#232b3b' }} />
      )))}
      {BLOCKS.map((b) => (
        <g key={b.row} className="block">
          <rect x={b.col * CELL} y={b.row * CELL} width={b.width * CELL} height={b.height * CELL} />
          <text x={b.col * CELL + 4} y={b.row * CELL + 16}>{b.ma} mA per point</text>
        </g>
      ))}
      {bumps.map(([r, c], i) => (
        <circle key={i} data-i={i} className="bump" cx={(c + 0.5) * CELL} cy={(r + 0.5) * CELL} r={CELL * 0.6} />
      ))}
      {children}
    </svg>
  )
}

export default function App() {
  const [beat, setBeat] = useState(0)
  const [bumps, setBumps] = useState(ORIGINAL)
  const [data, setData] = useState(null)
  const [pair, setPair] = useState(null)
  const [error, setError] = useState('')
  const [hover, setHover] = useState(null)
  const [playing, setPlaying] = useState(false)
  const [captions, setCaptions] = useState(() => {
    try { return JSON.parse(localStorage.getItem('captions-v3')) || BEATS.map((b) => b.text) }
    catch { return BEATS.map((b) => b.text) }
  })
  const drag = useRef(null)
  const current = BEATS[beat]
  const edited = bumps !== current.bumps

  useEffect(() => {
    const ctl = new AbortController()
    solve(bumps, ctl.signal)
      .then((d) => { setData(d); setError('') })
      .catch((e) => { if (e.name !== 'AbortError') setError('Backend not reachable. Is uvicorn running?') })
    return () => ctl.abort()
  }, [bumps])

  useEffect(() => {
    if (current.compare && !pair) {
      Promise.all([solve(MOVED), solve(CENTERED)]).then(setPair).catch(() => setError('Backend not reachable.'))
    }
  }, [current, pair])

  const show = (i) => { setBeat(i); setBumps(BEATS[i].bumps) }

  useEffect(() => {
    if (!playing) return
    const t = setTimeout(() => {
      if (beat === BEATS.length - 1) setPlaying(false)
      else show(beat + 1)
    }, current.secs * 1000)
    return () => clearTimeout(t)
  }, [playing, beat])

  const edit = (text) => {
    const next = captions.map((c, i) => (i === beat ? text : c))
    setCaptions(next)
    try { localStorage.setItem('captions-v3', JSON.stringify(next)) } catch {}
  }

  const cellAt = (e) => {
    const box = e.currentTarget.getBoundingClientRect()
    const clamp = (v) => Math.min(N - 1, Math.max(0, Math.floor(v * N)))
    return [clamp((e.clientY - box.top) / box.height), clamp((e.clientX - box.left) / box.width)]
  }

  const down = (e) => {
    if (e.target.dataset.i === undefined) return
    e.preventDefault()
    drag.current = Number(e.target.dataset.i)
    setPlaying(false)
  }

  const move = (e) => {
    const [r, c] = cellAt(e)
    setHover([r, c])
    const i = drag.current
    if (i === null || bumps.some(([a, b]) => a === r && b === c)) return
    setBumps(bumps.map((p, k) => (k === i ? [r, c] : p)))
  }

  return (
    <main>
      <h1>Reducing Voltage Loss on a Computer Chip</h1>
      <aside>
        <h2>The setup</h2>
        <dl>
          <dt>Chip</dt><dd>A 32 × 32 grid: 1,024 points joined by thin wires (0.05 Ω each)</dd>
          <dt><i className="dot" /> Power bumps</dt><dd>16 entry points supplying 1.0 V</dd>
          <dt><i className="box" /> Busy blocks</dt><dd>Use 12 and 9 mA per point. Everywhere else uses 0.5 mA</dd>
          <dt><i className="heat" /> Color</dt><dd>Voltage lost on the way. Brighter means more. 1 mV = 0.001 V</dd>
          <dt>Goal</dt><dd>Keep the worst loss small</dd>
        </dl>
        <p>Assumed values, not real chip data.</p>
      </aside>
      <section>
        <p className="stats" style={{ visibility: current.heat ? 'visible' : 'hidden' }}>
          {error ? <span className="error">{error}</span> : current.compare ? 'Two layouts, same chip' : data &&
            <>Worst loss <b>{data.peak.toFixed(2)} mV</b> · Average <b>{data.mean.toFixed(2)} mV</b></>}
        </p>
        <div className="stage">
          {current.compare ? (
            <div className="pair">
              {pair && [['One bump moved', MOVED], ['All centered', CENTERED]].map(([name, layout], i) => (
                <figure key={name}>
                  <Chip bumps={layout} drop={pair[i].drop} heat />
                  <figcaption>{name}<br />worst {pair[i].peak.toFixed(2)} mV<br />average {pair[i].mean.toFixed(2)} mV</figcaption>
                </figure>
              ))}
            </div>
          ) : (
            <Chip bumps={bumps} drop={data?.drop} heat={current.heat} onPointerDown={down} onPointerMove={move}
              onPointerUp={() => (drag.current = null)}
              onPointerLeave={() => { drag.current = null; setHover(null) }}>
              {current.point && !edited && <Pointer point={current.point} label={current.label} />}
            </Chip>
          )}
        </div>
        <p className="chapter">{current.scene + 1} of {SCENES.length} · {SCENES[current.scene]}</p>
        <p className="caption">{captions[beat]}</p>
        <p className="solved">
          {current.scene === 1 && data && `Solved 1,024 linear equations for 1,024 voltages in ${data.ms.toFixed(1)} milliseconds`}
        </p>
        <div className="controls">
          {SCENES.map((name, i) => (
            <button key={name} title={name} className={i === current.scene ? 'on' : ''}
              onClick={() => { setPlaying(false); show(BEATS.findIndex((b) => b.scene === i)) }}>{i + 1}</button>
          ))}
          <button onClick={() => { setPlaying(false); show((beat + 1) % BEATS.length) }}>Next</button>
          <button onClick={() => { if (!playing) show(0); setPlaying(!playing) }}>{playing ? 'Stop' : 'Play 60 s demo'}</button>
        </div>
        <p className="hover">
          {hover && data && !current.compare
            ? `Row ${hover[0]}, column ${hover[1]}: lost ${data.drop[hover[0]][hover[1]].toFixed(2)} mV, uses ${data.load[hover[0]][hover[1]]} mA`
            : 'Drag a blue dot. Hover to inspect a point.'}
        </p>
        <label>Edit this caption<input value={captions[beat]} onChange={(e) => edit(e.target.value)} /></label>
      </section>
    </main>
  )
}
