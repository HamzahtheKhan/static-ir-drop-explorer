# Design Note: How the Physics, Linear Algebra, and Solver Work

This document explains the circuit physics, matrix setup, and engineering trade-offs behind `static-ir-drop-explorer`. My goal in building the solver was to take two foundational physics rules; Ohm's Law and Kirchhoff's Current Law; and scale them up from a 3-resistor textbook problem to a 1,024-point interactive chip grid.

## 1. The Physical Model: Turning a Chip into a Resistor Grid

To simulate how voltage drops across a processor, I modeled the chip from above as a $32 \times 32$ grid ($N = 32$, or $1,024$ points total):

- **Wires as Resistors:** Every grid point $(r, c)$ is connected to its immediate up, down, left, and right neighbors by short metal wires, each with resistance $R_{\text{wire}} = 0.05\ \Omega$. Interior points have $4$ neighbors, edge points have $3$, and corner points have $2$.
- **Power Bumps as $1.0\text{ V}$ Sources:** $16$ points on the grid act as power bumps where electricity enters the chip. At these points, the voltage is held at $V_{DD} = 1.0\text{ V}$.
- **Circuits as Current Drains:** Transistors underneath each point pull current off the grid to do work:
  - **Busy Block 1** (rows `6..13`, cols `6..14`): draws $12\text{ mA}$ ($0.012\text{ A}$) per point.
  - **Busy Block 2** (rows `18..26`, cols `17..25`): draws $9\text{ mA}$ ($0.009\text{ A}$) per point.
  - **Idle Background** (everywhere else): draws $0.5\text{ mA}$ ($0.0005\text{ A}$) per point.

Because this is a **static** (steady-state DC) model, currents and voltages are constant over time;meaning capacitors and inductors don't play a role yet, and the entire grid behaves as a pure resistor network.

*(Note: All constants are simplified, assumed values chosen to make millivolt losses clear and intuitive, not real commercial chip specifications.)*

## 2. Writing the Equation for One Grid Point

How do we find the unknown voltage $v$ at every single point when every point affects its neighbors?

First, it helps to define **conductance ($g$)**, which is just the reciprocal of resistance:

$$g = \frac{1}{R_{\text{wire}}} = \frac{1}{0.05\ \Omega} = 20\ \Omega^{-1}$$

Using conductance makes Ohm's Law cleaner to write without fractions: the current flowing from a neighbor at voltage $v_{\text{neighbor}}$ into our point at voltage $v_i$ is simply:

$$I_{\text{branch}} = \frac{v_{\text{neighbor}} - v_i}{R_{\text{wire}}} = g(v_{\text{neighbor}} - v_i)$$

### Case A: The Point Is a Power Bump

If point $i$ has a power bump sitting directly on it, we already know its voltage; it is locked to the power supply:

$$1.0 \cdot v_i = V_{DD} \quad (1.0\text{ V})$$

### Case B: The Point Is a Regular Grid Node

If point $i$ is *not* a power bump, **Kirchhoff's Current Law (KCL)** says that electricity cannot pile up or disappear at an intersection:

$$\text{Total current flowing in from neighbors} = \text{Current pulled down by the chip load } (I_i)$$

Suppose an interior point $i$ has $4$ neighbors (up, down, left, right), which we call $\mathcal{N}(i)$. Summing the currents entering from all neighbors gives:

$$\sum_{j \in \mathcal{N}(i)} g(v_j - v_i) = I_i$$

For a point with $4$ neighbors, let's expand that sum out explicitly:

$$g(v_{\text{up}} - v_i) + g(v_{\text{down}} - v_i) + g(v_{\text{left}} - v_i) + g(v_{\text{right}} - v_i) = I_i$$

Collect the $-v_i$ terms together:

$$-4g v_i + g v_{\text{up}} + g v_{\text{down}} + g v_{\text{left}} + g v_{\text{right}} = I_i$$

Finally, multiply both sides by $-1$ so the main diagonal term ($v_i$) is positive; this matches lines 43–46 of `backend/app.py`:

$$4g v_i - g v_{\text{up}} - g v_{\text{down}} - g v_{\text{left}} - g v_{\text{right}} = -I_i$$

More generally, if a point is on an edge ($3$ neighbors) or a corner ($2$ neighbors), $4$ is just replaced by the number of valid neighbors $k = |\mathcal{N}(i)|$:

$$(k \cdot g) v_i - \sum_{j \in \mathcal{N}(i)} g v_j = -I_i$$

### Sanity Check on a Tiny 2-Point Example

Before trusting a 1,024-equation solver, it helps to verify the signs on a 2-point line:

- Point 0 is a power bump ($v_0 = 1.0\text{ V}$).
- Point 1 is 1 wire away ($g = 20$, meaning $R = 0.05\ \Omega$) and draws $I_1 = 0.01\text{ A}$ ($10\text{ mA}$).

Using our formula for Point 1 ($k = 1$ neighbor, which is Point 0):

$$(1 \cdot g) v_1 - g v_0 = -I_1$$

$$20 v_1 - 20(1.0) = -0.01 \implies 20 v_1 = 19.99 \implies v_1 = 0.9995\text{ V}$$

The voltage loss is $1.0\text{ V} - 0.9995\text{ V} = 0.0005\text{ V} = 0.5\text{ mV}$. Checking directly with Ohm's Law: $\Delta V = I \cdot R = 0.01\text{ A} \times 0.05\ \Omega = 0.0005\text{ V}$. The algebra and signs match exact circuit physics.

## 3. Turning the 2D Grid into a Matrix Equation ($\mathbf{Gv = b}$)

Linear algebra libraries solve 1D vectors of unknowns, whereas our chip is a 2D $32 \times 32$ square. To flatten the 2D grid into a single list of $1,024$ points numbered `0` to `1023`, `app.py` maps each `(row, col)` pair to a 1D index `i`:

$$i = r \cdot 32 + c$$

(And reverses it with `r, c = divmod(i, 32)`.)

Stacking all $1,024$ point equations together gives one matrix system:

$$\mathbf{Gv = b}$$

- **$\mathbf{G}$ ($1024 \times 1024$ Conductance Matrix):** Row $i$ holds the coefficients for point $i$'s equation.
  - If $i$ is a **power bump**: row $i$ has a `1.0` on the diagonal ($G_{i,i} = 1$) and `0` everywhere else.
  - If $i$ is a **regular point**: row $i$ has $+k \cdot g$ on the diagonal ($G_{i,i}$), $-g$ in the column of each neighbor $j$, and `0` everywhere else.
- **$\mathbf{v}$ ($1024 \times 1$ Unknown Voltage Vector):** The voltage at every grid point that we want to solve for.
- **$\mathbf{b}$ ($1024 \times 1$ Right-Hand Side Vector):** Contains $V_{DD}$ (`1.0`) at bump rows and $-I_i$ (negative load current in amps) at all other rows.

Once SciPy solves for $\mathbf{v}$, we reshape it back into a $32 \times 32$ grid and convert voltage loss into millivolts ($\text{mV}$):

$$\text{drop}_{r,c} = (V_{DD} - v_{r,c}) \times 1000$$

### Why You Need at Least One Power Bump

In `app.py`, if the user sends zero power bumps, the API immediately rejects the request (`"Add at least one bump"`). Both physically and mathematically, the system breaks without one:

- **Physically:** If load circuits pull current out of a grid that has no power source connected anywhere, there is no reference voltage.
- **Mathematically:** Without at least one `1.0 * v_i = 1.0` bump row to anchor the voltages, every single row in $\mathbf{G}$ has coefficients that add up to zero ($+4g - g - g - g - g = 0$). That makes the matrix **singular** (non-invertible); you could add $+5\text{ V}$ to every voltage on the grid and all the voltage differences would stay identical, meaning there is no unique solution. Adding even a single $1.0\text{ V}$ bump anchors the entire connected grid and guarantees one unique answer.

## 4. Making It Fast: Why Sparse Matrices Matter

When you drag a power bump across the screen with your mouse, the browser fires solve requests continuously as you cross grid squares. For dragging to feel smooth, the backend needs to solve those $1,024$ equations in just a couple of milliseconds.

A full $1024 \times 1024$ matrix has $1,048,576$ numbers. Solving a dense $1024 \times 1024$ matrix with standard Gaussian elimination (`numpy.linalg.solve`) wastes almost all of its time multiplying and adding zeros; because on a 2D grid, point `(0, 0)` isn't wired directly to point `(25, 30)`.

In fact, each row of $\mathbf{G}$ has at most **5 non-zero entries** (the point itself plus up to 4 neighbors):

$$\text{Non-zero entries} \le 5 \times 1024 = 5,120 \quad \text{out of } 1,048,576 \text{ slots}$$

Over **99.5%** of the matrix is empty zeros.

To take advantage of this in `app.py`:

1. Instead of allocating a million-element 2D array, we collect just the non-zero coordinates into three short Python lists: `(rows, cols, vals)`.
2. We pack them into a **Compressed Sparse Column (`csc_matrix`)** structure from `scipy.sparse`.
3. `scipy.sparse.linalg.spsolve(G, rhs)` solves the system using sparse $LU$ factorization, skipping the 99.5% zero entries and finishing in $\sim 1$ to $2$ milliseconds.

Even more importantly, this sparse setup prepares the project for Phase 2: if we scale the chip up $8\times$ wider to a $256 \times 256$ grid ($65,536$ nodes), a dense matrix would require $65,536^2 \times 8\text{ bytes} \approx 34\text{ GB}$ of RAM and crash immediately, whereas a sparse matrix takes only a few megabytes.

## 5. Frontend Design Choices

Building the React + SVG interface (`frontend/src/App.jsx`) involved two practical UI details to keep the data honest and responsive:

1. **Canceling Stale Network Requests (`AbortController`):** When dragging a blue power bump fast across several cells, multiple `POST /api/solve` requests might be in flight at once. Wrapping the `fetch` call inside a React `useEffect` with an `AbortController` cancels the previous request the instant a bump moves to a new square, preventing older responses from arriving late and causing the heatmap to flicker out of order.
2. **Color Scale That Matches Severity:** Instead of a rainbow color scale (where bright yellow or green in the middle can look brighter than red at the top), the heatmap interpolates across 6 RGB color stops from near-black ($0\text{ mV}$ lost) through deep purple and orange up to bright pale yellow ($8\text{ mV}$ lost). Brighter always means more voltage lost, making hotspots stand out immediately.

## 6. Key Engineering Takeaway from the Simulations

Walking through the layouts in `App.jsx` highlights why visual intuition alone isn't enough when designing hardware:

1. **Distance + High Draw Compound Together:** In the initial grid, the worst loss ($6.87\text{ mV}$ at row 11, col 11) happens inside the $12\text{ mA}$ block halfway between surrounding power bumps. Meanwhile, the bottom-right corner `(29, 29)` barely uses any power ($0.5\text{ mA}$), yet still loses substantial voltage because its electricity has to travel past a busy $9\text{ mA}$ block along resistive wires from `(24, 24)`.
2. **Fixing One Bottleneck Exposes Another:** Dragging one bump from `(8, 16)` over to `(11, 12)` right beside the primary hotspot drops peak chip loss from $6.87\text{ mV}$ to $6.57\text{ mV}$; at which point the lower $9\text{ mA}$ block becomes the new worst spot on the chip.
3. **Average vs. Worst-Case Trade-off:** Centering all 16 bumps evenly (`[4, 12, 20, 28]`) looks cleaner geometrically and drops the *average* voltage loss across the whole chip from $3.07\text{ mV}$ down to $2.43\text{ mV}$. Yet the *worst* point on the chip actually climbs from $6.87\text{ mV}$ up to $7.17\text{ mV}$, because centering shifts a bump that used to sit right on `(8, 8)` inside the $12\text{ mA}$ block slightly farther away from its core.

Because a processor fails if *any* critical circuit drops below its required voltage, chip designers have to optimize for the **worst hotspot**, not just the chip-wide average; motivating automated layout search and ML surrogates as the natural next step for this project.
