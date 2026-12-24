"""Finds triangles nobody can ever see and writes a GLB without them.
usage: hidden.py in.glb [out.glb] [--moving moving.json] [--pose "Door=68,Lid=70"]... [--eye x,y,z,radius]...
                 [--outside 260] [--near 0.4] [--far 0] [--low 0.15] [--under] [--check 60000]
It looks from all round the model, and from every --eye (axes as in the GLB, y up; seats, a player's head) in every pose.
--moving  nodes that move: {"Node": {"type": "turn" or "slide", "axis": [x,y,z], "min": 0, "max": 68}}. Without --pose it tests
          everything closed, half open, fully open, and at the lowest value. Full turns (wheels) get another angle in every pose.
--near    distance in metres of the closest outside eyes; --far 10 looks only from 10 m and more, for lighter versions
--low     lowest eye above the ground; --under also looks from below (a car that jumps or rolls over)
Meshes shared by several nodes keep what is seen on any of them. Glass hides nothing. Report: what went, per node."""
import json
import math
import os
import random
import struct
import sys
from collections import Counter

from glb import Scene, temp, tool


def poses(moving):
    """rest, half, full, lowest, plus turning angles for everything that goes round"""
    mv = {k: v for k, v in moving.items() if isinstance(v, dict) and "axis" in v}
    out = []
    for i, f in enumerate((lambda e: 0, lambda e: (e["min"] + e["max"]) / 2 if e["min"] >= 0 else e["max"] / 2, lambda e: e["max"], lambda e: e["min"])):
        out.append({k: (i * 47.0 if e["type"] == "turn" and e["max"] - e["min"] >= 360 else f(e)) for k, e in mv.items()})
    return out


def cameras(lo, hi, n, near, far, low, under, rnd):
    """eyes on boxes and balls round the model"""
    c = [(a + b) / 2 for a, b in zip(lo, hi)]
    half = [(b - a) / 2 for a, b in zip(lo, hi)]
    r = math.dist(lo, hi) / 2
    out = []
    k = 0
    while len(out) < n:
        k += 1
        u, v = (k * .7548777) % 1, (k * .5698403) % 1        # two numbers that do not follow each other, or all eyes sit on one line
        y = -1 + 2 * u if under else -.35 + 1.35 * u
        a = 2 * math.pi * v + rnd.random() * .1
        s = math.sqrt(max(0, 1 - y * y))
        d = (s * math.cos(a), y, s * math.sin(a))
        if far:
            p = [c[i] + d[i] * (r * .5 + far * (1 + .5 * (k % 2))) for i in range(3)]
        elif k % 3:
            m = max(abs(d[i]) / (half[i] + near * (1 + 2 * (k % 2))) for i in range(3))
            p = [c[i] + d[i] / m for i in range(3)]
        else:
            p = [c[i] + d[i] * r * 2.2 for i in range(3)]
        if under or p[1] > lo[1] + low:
            out.append(p)
    return out


def visible(scene, moving=None, pose_list=None, eyes=(), outside=260, near=.4, far=0, low=.15, under=False, check=60000, seed=1):
    """returns {(mesh, primitive): bytes with 1 for every triangle that can be seen} and a line of text"""
    rnd = random.Random(seed)
    pose_list = pose_list or (poses(moving) if moving else [{}])
    start, n = {}, 0
    f = bytearray()
    for m, prims in enumerate(scene.meshes):
        for k, p in enumerate(prims):
            start[m, k] = n
            P, I = p.attr["POSITION"][3], p.idx
            flag = bytes([scene.transparent(p) + 2 * scene.double(p)])
            pt = [P[i:i + 3].tobytes() for i in range(0, len(P), 3)]
            f += b"".join(pt[I[t]] + pt[I[t + 1]] + pt[I[t + 2]] + flag for t in range(0, len(I), 3))
            n += len(I) // 3
    inst = []
    for i, node in enumerate(scene.j["nodes"]):
        if "mesh" in node:
            for k, p in enumerate(scene.meshes[node["mesh"]]):
                s = start[node["mesh"], k]
                inst += [struct.pack("<ii", s + t, i) for t in range(len(p.idx) // 3)]
    b, o = temp(".bin"), temp(".vis")
    with open(b, "wb") as h:
        h.write(struct.pack("<i", n) + bytes(f) + struct.pack("<i", len(inst)) + b"".join(inst) + struct.pack("<i", len(pose_list)))
        for q in pose_list:
            M = [m or (0,) * 12 for m in scene.matrices(q, moving or {})]
            lo, hi = [1e9] * 3, [-1e9] * 3
            for i, node in enumerate(scene.j["nodes"]):
                if "mesh" in node:
                    for p in scene.meshes[node["mesh"]]:
                        P = p.attr["POSITION"][3]
                        for x, y, z in zip(P[0::21], P[1::21], P[2::21]):
                            for r in range(3):
                                v = M[i][4 * r] * x + M[i][4 * r + 1] * y + M[i][4 * r + 2] * z + M[i][4 * r + 3]
                                lo[r], hi[r] = min(lo[r], v), max(hi[r], v)
            cams = cameras(lo, hi, outside, near, far, low, under, rnd)
            for e in eyes:
                for _ in range(24):
                    cams.append([v + rnd.uniform(-e[3], e[3]) for v in e[:3]])
            h.write(struct.pack("<i", len(M)) + b"".join(struct.pack("<12f", *m) for m in M) + struct.pack("<i", len(cams)) + b"".join(struct.pack("<3f", *c) for c in cams))
    text = tool("hidden", b, o, check)
    v = open(o, "rb").read()
    os.remove(b)
    os.remove(o)
    return {(m, k): v[s:s + len(scene.meshes[m][k].idx) // 3] for (m, k), s in start.items()}, text


if __name__ == "__main__":
    a, opt, many = [], {}, {"--pose": [], "--eye": []}
    it = iter(sys.argv[1:])
    for x in it:
        if x in many:
            many[x].append(next(it))
        elif x == "--under":
            opt["under"] = True
        elif x.startswith("--"):
            opt[x[2:]] = next(it)
        else:
            a.append(x)
    if not a:
        sys.exit(__doc__)
    s = Scene(a[0])
    mv = json.load(open(opt.pop("moving"))) if "moving" in opt else {}
    ps = [{k: float(v) for k, v in (e.split("=") for e in p.split(",") if e)} for p in many["--pose"]]
    kw = {k: v if k == "under" else int(v) if k in ("outside", "check") else float(v) for k, v in opt.items()}
    seen, text = visible(s, mv, ps, [tuple(map(float, e.split(","))) for e in many["--eye"]], **kw)
    print(text)
    before, gone = s.triangles(), Counter()
    for n in s.j["nodes"]:
        if "mesh" in n:
            gone[n.get("name", "?")] += sum(seen[n["mesh"], k].count(0) for k in range(len(s.meshes[n["mesh"]])))
    for (m, k), v in seen.items():
        s.meshes[m][k].keep([t for t, q in enumerate(v) if q])
    print(f"{before:,} -> {s.triangles():,} triangles")
    print("removed:", ", ".join(f"{n} {c:,}" for n, c in gone.most_common(20) if c))
    if len(a) > 1:
        s.save(a[1])
