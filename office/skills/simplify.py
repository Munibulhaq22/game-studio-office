"""Takes needless rows and slivers out of a GLB. Outline and shading stay within a tolerance you choose.
usage: simplify.py in.glb out.glb [--mm 0.4] [--degrees 6] [--drop 0]
--mm       how far the surface may move, in millimetres
--degrees  how far the shading may turn
--drop     loose pieces smaller than this many millimetres are left out (every node keeps its biggest piece)
Good values: game version 0.3 to 0.5 mm and 6 degrees; judged at 10 m 3 to 6 mm and 20 degrees; at 30 m 10 to 20 mm and 40 degrees.
Points never move, so normals stay those of the dense model. Faces that carry a picture are left alone."""
import array
import math
import os
import struct
import sys

from glb import Scene, temp, tool


def pieces(P, I):
    """connected pieces: list of (size, [triangles])"""
    up, first = {}, {}
    n = len(P) // 3
    pt = [first.setdefault(P[3 * i:3 * i + 3].tobytes(), i) for i in range(n)]

    def root(i):
        while up.get(i, i) != i:
            up[i] = up.get(up[i], up[i])
            i = up[i]
        return i
    for t in range(0, len(I), 3):
        a, b, c = root(pt[I[t]]), root(pt[I[t + 1]]), root(pt[I[t + 2]])
        up[b] = a
        up[root(c)] = a
    out = {}
    for t in range(0, len(I), 3):
        out.setdefault(root(pt[I[t]]), []).append(t // 3)
    res = []
    for ts in out.values():
        q = {I[3 * t + k] for t in ts for k in range(3)}
        res.append((math.sqrt(sum((max(P[3 * i + k] for i in q) - min(P[3 * i + k] for i in q)) ** 2 for k in range(3))), ts))
    return sorted(res, key=lambda e: -e[0])


def weld(prim):
    """one point for equal position, picture place and (nearly) equal normal"""
    P, N, T = prim.attr["POSITION"][3], prim.get("NORMAL"), prim.attr.get("TEXCOORD_0")
    seen, to, pts = {}, [], []
    for i in range(len(P) // 3):
        k = P[3 * i:3 * i + 3].tobytes() + (T[3][2 * i:2 * i + 2].tobytes() if T else b"")
        n = N[3 * i:3 * i + 3]
        for j in seen.setdefault(k, []):
            if sum(a * b for a, b in zip(n, N[3 * j:3 * j + 3])) > .9962:      # 5 degrees
                to.append(j)
                break
        else:
            seen[k].append(i)
            to.append(i)
    prim.idx = [to[i] for i in prim.idx]
    prim.keep([t for t in range(len(prim.idx) // 3) if len({prim.idx[3 * t], prim.idx[3 * t + 1], prim.idx[3 * t + 2]}) == 3])


def order(prim, size=16):
    """triangles in an order that suits the vertex cache, points in the order of use (Tipsify)"""
    I, n = prim.idx, len(prim.attr["POSITION"][3]) // 3
    at = [[] for _ in range(n)]
    for t in range(len(I) // 3):
        for k in range(3):
            at[I[3 * t + k]].append(t)
    live, stamp, done, out, dead, time, scan, f = [len(a) for a in at], [0] * n, bytearray(len(I) // 3), [], [], size + 1, 0, 0
    while f is not None and n:
        near = []
        for t in at[f]:
            if not done[t]:
                done[t] = 1
                out.append(t)
                for v in I[3 * t:3 * t + 3]:
                    dead.append(v)
                    near.append(v)
                    live[v] -= 1
                    if time - stamp[v] > size:
                        stamp[v] = time
                        time += 1
        best, f = -1, None
        for v in near:
            if live[v] > 0:
                p = time - stamp[v] if time - stamp[v] + 2 * live[v] <= size else 0
                if p > best:
                    best, f = p, v
        while f is None and dead:
            v = dead.pop()
            f = v if live[v] > 0 else None
        while f is None and scan < n:
            f = scan if live[scan] > 0 else None
            scan += 1
    prim.keep(out)


def simplify(prims, mm=.4, degrees=6, scale=None):
    """prims: list of Prim. scale: per primitive None or one factor per point (0 = do not touch)"""
    f = bytearray(struct.pack("<i", len(prims)))
    for q, p in enumerate(prims):
        P, N, T = p.attr["POSITION"][3], p.get("NORMAL"), p.get("TEXCOORD_0", 2)
        n = len(P) // 3
        sc = scale[q] if scale and scale[q] else [1] * n
        f += struct.pack("<ii", n, len(p.idx) // 3)
        f += b"".join(struct.pack("<9f", *P[3 * i:3 * i + 3], *N[3 * i:3 * i + 3], T[2 * i], T[2 * i + 1], sc[i] * mm / 1000) for i in range(n)) + array.array("i", p.idx).tobytes()
    b, o = temp(".bin"), temp(".out")
    open(b, "wb").write(f)
    tool("simplify", b, o, degrees)
    d = array.array("i")
    d.frombytes(open(o, "rb").read())
    os.remove(b)
    os.remove(o)
    at, src = 0, []
    for p in prims:
        n = d[at]
        r = d[at + 1:at + 1 + 7 * n]
        at += 1 + 7 * n
        src.append(list(r[0::7]))
        new, idx = {}, []
        for t in range(0, 7 * n, 7):
            for k in (1, 3, 5):
                idx.append(new.setdefault((r[t + k], r[t + k + 1]), len(new)))      # place from one point, shading from another
        P = p.attr["POSITION"][3]
        place = array.array("f", [c for q, _ in new for c in P[3 * q:3 * q + 3]])
        p.pick([q for _, q in new], idx)
        p.attr["POSITION"] = p.attr["POSITION"][:3] + (place,)
    return src


if __name__ == "__main__":
    a = sys.argv[1:]
    if len(a) < 2:
        sys.exit(__doc__)
    opt = lambda k, d: float(a[a.index(k) + 1]) if k in a else d
    s = Scene(a[0])
    before, drop = s.triangles(), opt("--drop", 0) / 1000
    every = [p for m in s.meshes for p in m if p.idx]
    for p in every:
        m = p.rest.get("material")
        if m is None or "exture" not in str(s.j["materials"][m]):      # picture places nobody uses only split points
            for k in ("TEXCOORD_0", "TEXCOORD_1", "TANGENT"):
                p.attr.pop(k, None)
        weld(p)
    if drop:
        for m in s.meshes:
            big = max((pieces(p.attr["POSITION"][3], p.idx)[0][0], i) for i, p in enumerate(m) if p.idx)[1]
            for i, p in enumerate(m):
                if p.idx:
                    r = pieces(p.attr["POSITION"][3], p.idx)
                    p.keep([t for k, (size, ts) in enumerate(r) if size >= drop or (i == big and k == 0) for t in ts])
    every = [p for p in every if p.idx]
    simplify(every, opt("--mm", .4), opt("--degrees", 6))
    for p in every:
        weld(p)
        order(p)
    print(f"{before:,} -> {s.triangles():,} triangles")
    s.save(a[1])
