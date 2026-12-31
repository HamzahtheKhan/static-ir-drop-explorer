import time

import numpy as np
import scipy.sparse as sp
import scipy.sparse.linalg as spla
from fastapi import FastAPI, HTTPException
from pydantic import BaseModel, Field

N, VDD, R_WIRE, IDLE_A = 32, 1.0, 0.05, 0.0005
app = FastAPI()


class Block(BaseModel):
    row: int = Field(ge=0, lt=N)
    col: int = Field(ge=0, lt=N)
    height: int = Field(ge=1, le=N)
    width: int = Field(ge=1, le=N)
    ma: float = Field(ge=0, le=100)


class Layout(BaseModel):
    bumps: list[tuple[int, int]]
    blocks: list[Block]


@app.post("/api/solve")
def solve(layout: Layout):
    bumps = {r * N + c for r, c in layout.bumps if 0 <= r < N and 0 <= c < N}
    if not bumps:
        raise HTTPException(400, "Add at least one bump")

    load = np.full((N, N), IDLE_A)
    for b in layout.blocks:
        load[b.row:b.row + b.height, b.col:b.col + b.width] = b.ma / 1000

    g = 1 / R_WIRE
    rows, cols, vals = [], [], []
    rhs = -load.ravel()
    for i in range(N * N):
        r, c = divmod(i, N)
        if i in bumps:
            rows.append(i), cols.append(i), vals.append(1.0)
            rhs[i] = VDD
            continue
        neighbors = [(r + dr, c + dc) for dr, dc in ((-1, 0), (1, 0), (0, -1), (0, 1))]
        neighbors = [(a, b) for a, b in neighbors if 0 <= a < N and 0 <= b < N]
        for a, b in neighbors:
            rows.append(i), cols.append(a * N + b), vals.append(-g)
        rows.append(i), cols.append(i), vals.append(g * len(neighbors))

    G = sp.csc_matrix((vals, (rows, cols)), shape=(N * N, N * N))
    start = time.perf_counter()
    v = spla.spsolve(G, rhs)
    ms = (time.perf_counter() - start) * 1000
    drop = (VDD - v.reshape(N, N)) * 1000
    return {"drop": drop.round(4).tolist(), "load": (load * 1000).tolist(),
            "peak": float(drop.max()), "mean": float(drop.mean()), "ms": ms}
