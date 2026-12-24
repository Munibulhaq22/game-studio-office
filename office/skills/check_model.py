"""Shows what a GLB model costs a game, and where the cost sits. Needs only Python.
usage: check_model.py model.glb [--max TRIANGLES] [--top 25]
Ends with exit code 1 when the model is over --max."""
import json
import math
import struct
import sys
from collections import Counter, defaultdict

SIZE = {5120: ("b", 1), 5121: ("B", 1), 5122: ("h", 2), 5123: ("H", 2), 5125: ("I", 4), 5126: ("f", 4)}
WIDTH = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4, "MAT4": 16}


def load(path):
    data = open(path, "rb").read()
    if data[:4] != b"glTF":
        sys.exit(f"{path} is not a GLB file")
    n = struct.unpack_from("<I", data, 12)[0]
    return json.loads(data[20:20 + n]), data[28 + n:]


def values(j, blob, index):
    a = j["accessors"][index]
    view = j["bufferViews"][a["bufferView"]]
    code, size = SIZE[a["componentType"]]
    width = WIDTH[a["type"]]
    start, step = view.get("byteOffset", 0) + a.get("byteOffset", 0), view.get("byteStride", size * width)
    if step == size * width:
        flat = struct.unpack_from(f"<{a['count'] * width}{code}", blob, start)
        return flat if width == 1 else list(zip(*[iter(flat)] * width))
    rows = [struct.unpack_from(f"<{width}{code}", blob, start + i * step) for i in range(a["count"])]
    return [r[0] for r in rows] if width == 1 else rows


def main():
    args = sys.argv[1:]
    option = lambda name, default: int(args[args.index(name) + 1]) if name in args else default
    if not args or args[0].startswith("--"):
        sys.exit(__doc__)
    j, blob = load(args[0])
    limit, top = option("--max", 0), option("--top", 25)
    names = [m.get("name", str(i)) for i, m in enumerate(j.get("materials", []))]
    parts, by_material = [], Counter()
    triangles = corners = points = slivers = tiny = calls = 0
    low, high = [math.inf] * 3, [-math.inf] * 3
    for node in j["nodes"]:
        if "mesh" not in node:
            continue
        for p in j["meshes"][node["mesh"]]["primitives"]:
            pos = values(j, blob, p["attributes"]["POSITION"])
            idx = values(j, blob, p["indices"]) if "indices" in p else range(len(pos))
            area = 0
            for t in range(0, len(idx) - 2, 3):
                a, b, c = pos[idx[t]], pos[idx[t + 1]], pos[idx[t + 2]]
                x, y, z = math.dist(a, b), math.dist(b, c), math.dist(c, a)
                s = (x + y + z) / 2
                f = math.sqrt(max(0, s * (s - x) * (s - y) * (s - z)))
                area += f
                longest = max(x, y, z)
                slivers += f < longest * longest * 0.02
                tiny += longest < 0.004
            count = len(idx) // 3
            material = names[p["material"]] if "material" in p else "-"
            parts.append((count, len(pos), area, node.get("name", "?"), material))
            by_material[material] += count
            triangles, corners, calls = triangles + count, corners + len(pos), calls + 1
            points += len(set(pos))
    print(f"{args[0]}: {triangles:,} triangles, {corners:,} vertices, {calls} draw calls, {len(names)} materials, {len(blob) / 1e6:.1f} MB")
    print(f"vertices per position {corners / max(points, 1):.2f} (1.0 to 1.4 is good, more means needless seams)")
    print(f"sides shorter than 4 mm: {tiny:,} triangles, slivers: {slivers:,} triangles")
    print("\nmost expensive\ntriangles  share   per 100 cm2  part / material")
    for count, _, area, node, material in sorted(parts, reverse=True)[:top]:
        print(f"{count:9,} {count / triangles:6.1%} {count / max(area * 100, 1e-6):12.1f}  {node} / {material}")
    nodes = defaultdict(int)
    for count, _, _, node, _ in parts:
        nodes[node] += 1
    print("\nmaterials:", ", ".join(f"{m} {c:,}" for m, c in by_material.most_common()))
    print("most draw calls:", ", ".join(f"{n} {c}" for n, c in sorted(nodes.items(), key=lambda x: -x[1])[:8]))
    if limit and triangles > limit:
        print(f"\nOVER the limit of {limit:,} by {triangles - limit:,}")
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
