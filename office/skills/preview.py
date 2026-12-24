"""Pictures of a GLB the way a player sees it: textures, reflections, glass, faces seen from behind are invisible as in a game.
usage: preview.py model.glb outdir "name:ex,ey,ez,tx,ty,tz,fov[,inside[,exposure]];..." [--moving moving.json] [--pose "Node=value,..."] [--size 960x540] [--spp 8] [--wire]
Axes as in the GLB: y up. inside 1 lights a cabin. More than about 20 seconds: use fewer samples."""
import json
import os
import struct
import sys

from glb import Scene, temp, tool


def render(path, out, shots, moving=None, pose=None, size=(960, 540), spp=8, wire=False):
    s = Scene(path)
    M = s.matrices(pose, moving or {})
    j = s.j
    f = bytearray(struct.pack("<i", len(j.get("images", []))))
    for im in j.get("images", []):
        d = s.view(im["bufferView"])
        f += struct.pack("<i", len(d)) + d
    tex = lambda e: j["textures"][e["index"]]["source"] if e else -1
    mats = j.get("materials", []) or [{}]
    f += struct.pack("<i", len(mats))
    for m in mats:
        p = m.get("pbrMetallicRoughness", {})
        c = p.get("baseColorFactor", [1, 1, 1, 1])
        c = c if m.get("alphaMode") == "BLEND" else [*c[:3], 1]
        f += struct.pack("<9f3i", *c, p.get("metallicFactor", 1), p.get("roughnessFactor", 1), *m.get("emissiveFactor", [0, 0, 0]), tex(p.get("baseColorTexture")), tex(p.get("metallicRoughnessTexture")), tex(m.get("emissiveTexture")))
    tris, low = [], 1e9
    for i, n in enumerate(j["nodes"]):
        if "mesh" not in n or M[i] is None:
            continue
        a = M[i]
        for p in s.meshes[n["mesh"]]:
            P, N, T = p.get("POSITION"), p.get("NORMAL"), p.get("TEXCOORD_0", 2)
            row = []
            for x, y, z, u, v, w, q, r in zip(P[0::3], P[1::3], P[2::3], N[0::3], N[1::3], N[2::3], T[0::2], T[1::2]):
                Y = a[4] * x + a[5] * y + a[6] * z + a[7]
                low = min(low, Y)
                row.append(struct.pack("<8f", a[0] * x + a[1] * y + a[2] * z + a[3], Y, a[8] * x + a[9] * y + a[10] * z + a[11], a[0] * u + a[1] * v + a[2] * w, a[4] * u + a[5] * v + a[6] * w, a[8] * u + a[9] * v + a[10] * w, q, r))
            m = struct.pack("<i", p.rest.get("material", 0))
            I = p.idx
            tris += [m + row[I[k]] + row[I[k + 1]] + row[I[k + 2]] for k in range(0, len(I), 3)]
    b = temp(".bin")
    open(b, "wb").write(bytes(f) + struct.pack("<if", len(tris), min(low, 0) if low > -.05 else low) + b"".join(tris))
    args = []
    for name, cam in shots.items():
        args += [os.path.join(out, name + ".png"), ",".join(map(str, cam))]
    tool("render", b, size[0], size[1], spp, int(wire), *args)
    os.remove(b)
    return args[0::2]


if __name__ == "__main__":
    a = sys.argv[1:]
    if len(a) < 3:
        sys.exit(__doc__)
    opt = lambda k, d: a[a.index(k) + 1] if k in a else d
    shots = {x.split(":")[0].strip(): [float(v) for v in x.split(":")[1].split(",")] for x in a[2].split(";") if x.strip()}
    mv = json.load(open(opt("--moving", ""))) if "--moving" in a else {}
    pose = {k: float(v) for k, v in (x.split("=") for x in opt("--pose", "").split(",") if x)}
    print("\n".join(render(a[0], a[1], shots, mv, pose, tuple(map(int, opt("--size", "960x540").split("x"))), int(opt("--spp", 8)), "--wire" in a)))
