After modeling delay along a single wire ([rc-wire-delay-simulator](https://github.com/HamzahtheKhan/rc-wire-delay-simulator)), I wanted to see how resistance affects power across a whole grid.

---

# Static IR-Drop Explorer

An interactive circuit solver and visualizer that simulates static IR drop (voltage loss across resistive wires) on a simplified $32 \times 32$ microprocessor power grid.

I built this project to explore a fundamental hardware engineering question: When a computer chip has busy, power-hungry regions;  
where should you place its power entry points to minimize voltage loss?  
and how fast can we calculate the result?

## Why Voltage Loss Matters on a Chip

Modern processors run at very low voltages (around $1.0\text{ V}$) while drawing large amounts of current across billions of transistors. Power enters the chip through small contact points called power bumps and travels horizontally across a microscopic grid of metal wires.

On a real chip, these wires are nanometers thick and have measurable resistance. By Ohm's Law ($\Delta V = I \cdot R$), as current flows along the grid toward busy circuits, voltage drops along the way, known in chip design as IR drop. If the voltage reaching a circuit drops too far, transistors switch more slowly, causing timing errors or crashes.

## What This App Does

- **Live 1,024-Node Circuit Solver:** Models the chip as a $32 \times 32$ grid of resistors (1,024 points) and solves the resulting system of 1,024 linear equations in ~1–2 milliseconds using Python and `scipy.sparse`.
- **Interactive Drag-and-Drop Grid:** Drag any of the 16 power bumps (blue dots) to a new location on the chip and watch the voltage heatmap update immediately.
- **Point-by-Point Inspection:** Hover over any cell on the $32 \times 32$ grid to inspect its exact voltage loss (in mV) and current draw (in mA).
- **60-Second Guided Demo:** Steps through a 5-part walkthrough showing where hotspots form, what happens when you move a bump toward a busy block, and why optimizing for *average* voltage loss can actually make the worst spot worse.

## How the Math Works (Quick Summary)

Each of the 1,024 points on the $32 \times 32$ chip is modeled using two rules from DC circuits; Ohm's Law and Kirchhoff's Current Law (KCL):

1. **Power Bumps ($1.0\text{ V}$):** The 16 power bumps are fixed directly at $V_{DD} = 1.0\text{ V}$.
2. **Wire Grid ($0.05\ \Omega$):** Every grid point connects to its up, down, left, and right neighbors through short wire segments of resistance $R = 0.05\ \Omega$ (conductance $g = \frac{1}{R} = 20\text{ S}$).
3. **Current Loads:** Busy circuit blocks draw $12\text{ mA}$ and $9\text{ mA}$ per point, while idle background areas draw $0.5\text{ mA}$ per point.
4. **Solving the Grid:** Writing Kirchhoff's Current Law (current flowing in = current flowing out) at every point creates 1,024 simultaneous linear equations:

$$Gv = b$$

Because each point only touches at most 4 neighbors, over 99.5% of the $1,024 \times 1,024$ matrix $G$ is zeros. Storing only the non-zero entries in a sparse matrix lets SciPy solve all 1,024 unknown voltages in about a millisecond.

For a step-by-step walkthrough of the node equations, a concrete tiny-grid example, and why sparse matrices make real-time dragging possible, read [`DESIGN_NOTE.md`](DESIGN_NOTE.md).

## A Surprising Result: Average Loss vs. Worst Hotspot

Testing different layouts in the app revealed an important engineering trade-off between lowering the average loss across the whole chip and fixing the single worst hotspot:

| Power Bump Layout | Average Loss | Worst Hotspot | What Happened? |
| --- | --- | --- | --- |
| Original Grid (`[0, 8, 16, 24]`) | 3.07 mV | 6.87 mV | Bumps sit shifted toward the top-left edges, leaving the bottom-right overhang far from power. |
| One Bump Moved (`(8,16) -> (11,12)`) | 3.05 mV | 6.57 mV | Moving one bump next to the busiest $12\text{ mA}$ block lowers the worst loss on the chip; and shifts the bottleneck to the lower block. |
| All Bumps Centered (`[4, 12, 20, 28]`) | 2.43 mV | 7.17 mV | Centering the grid cuts average loss by 20%+ but makes the worst spot worse because bumps sit slightly farther from the center of the $12\text{ mA}$ block. |

On a real processor, the single worst hotspot limits how fast the chip can run; showing that "better" depends on what you measure, and symmetric layouts aren't always optimal when the workload itself is uneven.

## Project Structure

```text
static-ir-drop-explorer/
├── backend/
│   ├── app.py              # FastAPI endpoint (/api/solve) + SciPy sparse solver
│   └── requirements.txt    # Python dependencies (FastAPI, Uvicorn, NumPy, SciPy)
├── frontend/
│   ├── index.html          # App entry point
│   ├── package.json        # React 18 + Vite setup
│   ├── vite.config.js      # Dev server & API proxy config
│   └── src/
│       ├── App.jsx         # Interactive SVG heatmap, drag handlers, 5-scene demo
│       ├── main.jsx        # React root mount
│       └── style.css       # Dark theme and layout styles
├── DESIGN_NOTE.md          # Detailed circuit physics, matrix math, and design choices
└── README.md               # Project overview and setup instructions
```

## Running Locally

### Prerequisites
- Python 3.10+
- Node.js 18+ and npm

### 1. Start the Python Backend

```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
uvicorn app:app --reload --port 8000
```

### 2. Start the React Frontend

In a second terminal:

```powershell
cd frontend
npm install
npm run dev
```

Open the local URL printed by Vite (usually `http://localhost:5173`) in your browser.

## Roadmap & Limitations

This model uses assumed educational values rather than proprietary silicon data, and simplifies a real multi-layer 3D power grid into a single 2D resistive layer under steady DC load.

- **Phase 1 (done – Jan 2027):** Solve them exactly in Python (see [`DESIGN_NOTE.md`](DESIGN_NOTE.md)) and draw the maps.
- **Phase 2 (planned – Mar 2027):** Generate 1,000+ example workloads with 1–4 busy blocks.
- **Phase 3 (planned – Jun 2027):** Train a small neural network to predict the map.

Next steps for Phase 2 / 3:

1. **Automated Layout Search:** Run optimization algorithms (such as simulated annealing or hill-climbing) over the solver to automatically search thousands of bump placements for the lowest worst-case voltage drop.
2. **Machine Learning Speedup:** Use this physics solver to generate training data and test whether a neural network can accurately predict the IR-drop heatmap faster than solving linear equations as grid sizes scale up (e.g., $256 \times 256$ and beyond).
