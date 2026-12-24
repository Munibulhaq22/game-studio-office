"""Reads and writes GLB files for the tools in this folder, and starts meshtools.cs. Needs only Python and Windows."""
import array
import hashlib
import json
import math
import os
import struct
import subprocess
import tempfile

CODE = {5120: "b", 5121: "B", 5122: "h", 5123: "H", 5125: "I", 5126: "f"}
WIDTH = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4, "MAT2": 4, "MAT3": 9, "MAT4": 16}
HERE = os.path.dirname(os.path.abspath(__file__))
ONE = (1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0)


class Prim:
    """attr: name -> (width, code, accessor extras, flat array); idx: list of vertex numbers"""
    def __init__(self, attr, idx, rest):
        self.attr, self.idx, self.rest = attr, idx, rest

    def get(self, name, width=3):
        a = self.attr.get(name)
        n = len(self.attr["POSITION"][3]) // 3
        if a is None:
            return array.array("f", bytes(4 * width * n))
        if a[1] == "f":
            return a[3]
        top = {"B": 255, "H": 65535, "b": 127, "h": 32767}[a[1]]
        return array.array("f", [v / top for v in a[3]])

    def keep(self, triangles):
        """keeps the listed triangles and drops points that nothing uses"""
        new, idx = {}, []
        for t in triangles:
            for k in self.idx[3 * t:3 * t + 3]:
                idx.append(new.setdefault(k, len(new)))
        self.pick(list(new), idx)

    def pick(self, points, idx):
        for name, (w, c, extra, v) in list(self.attr.items()):
            out = array.array(c)
            for k in points:
                out.extend(v[k * w:k * w + w])
            self.attr[name] = (w, c, extra, out)
        self.idx = idx


class Scene:
    def __init__(self, path):
        data = open(path, "rb").read()
        if data[:4] != b"glTF":
            raise SystemExit(f"{path} is not a GLB file")
        n = struct.unpack_from("<I", data, 12)[0]
        self.j, self.blob, self.path = json.loads(data[20:20 + n]), data[28 + n:], path
        self.used = set()
        self.meshes = []
        for m in self.j.get("meshes", []):
            prims = []
            for p in m["primitives"]:
                if p.get("mode", 4) != 4 or "targets" in p:
                    raise SystemExit("only plain triangle meshes are supported")
                attr = {k: self.read(i) for k, i in p["attributes"].items()}
                idx = list(self.read(p["indices"])[3]) if "indices" in p else list(range(len(attr["POSITION"][3]) // 3))
                self.used.update([*p["attributes"].values(), *([p["indices"]] if "indices" in p else [])])
                prims.append(Prim(attr, idx, {k: v for k, v in p.items() if k not in ("attributes", "indices")}))
            self.meshes.append(prims)

    def view(self, i):
        v = self.j["bufferViews"][i]
        o = v.get("byteOffset", 0)
        return self.blob[o:o + v["byteLength"]]

    def read(self, i):
        a = self.j["accessors"][i]
        v = self.j["bufferViews"][a["bufferView"]]
        c, w = CODE[a["componentType"]], WIDTH[a["type"]]
        size = struct.calcsize(c) * w
        o, step = v.get("byteOffset", 0) + a.get("byteOffset", 0), v.get("byteStride", size)
        out = array.array(c)
        if step == size:
            out.frombytes(self.blob[o:o + size * a["count"]])
        else:
            for k in range(a["count"]):
                out.frombytes(self.blob[o + k * step:o + k * step + size])
        return w, c, {k: a[k] for k in ("normalized",) if k in a}, out

    def transparent(self, prim):
        m = prim.rest.get("material")
        return m is not None and self.j["materials"][m].get("alphaMode", "OPAQUE") != "OPAQUE"

    def double(self, prim):
        m = prim.rest.get("material")
        return m is not None and self.j["materials"][m].get("doubleSided", False)

    def matrices(self, pose=None, moving=None):
        """world matrix (3 rows of 4) per node; pose: node name -> value, measured as moving.json says"""
        out = [None] * len(self.j["nodes"])

        def mul(a, b):
            return tuple(sum(a[4 * r + k] * b[4 * k + c] for k in range(3)) + (a[4 * r + 3] if c == 3 else 0) for r in range(3) for c in range(4))

        def walk(i, parent):
            n = self.j["nodes"][i]
            if "matrix" in n:
                m = n["matrix"]
                own = tuple(m[4 * c + r] for r in range(3) for c in range(4))
            else:
                t, q, s = list(n.get("translation", (0, 0, 0))), n.get("rotation", (0, 0, 0, 1)), n.get("scale", (1, 1, 1))
                name = n.get("name")
                if pose and name in pose and name in moving:
                    e, v = moving[name], pose[name]
                    if e["type"] == "slide":
                        t = [a + b * v for a, b in zip(t, e["axis"])]
                    else:
                        h = math.radians(v) / 2
                        q = [a * math.sin(h) for a in e["axis"]] + [math.cos(h)]
                x, y, z, w = q
                r = (1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w), 2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w), 2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y))
                own = tuple(v for k in range(3) for v in (r[3 * k] * s[0], r[3 * k + 1] * s[1], r[3 * k + 2] * s[2], t[k]))
            out[i] = mul(parent, own)
            for c in n.get("children", []):
                walk(c, out[i])
        for r in self.j["scenes"][self.j.get("scene", 0)]["nodes"]:
            walk(r, ONE)
        return out

    def save(self, path):
        j = json.loads(json.dumps(self.j))
        buf, views, accs, new = bytearray(), [], [], {}

        def add(b, extra=None):
            while len(buf) % 4:
                buf.append(0)
            views.append({"buffer": 0, "byteOffset": len(buf), "byteLength": len(b), **(extra or {})})
            buf.extend(b)
            return len(views) - 1
        old = {}
        for i, a in enumerate(self.j.get("accessors", [])):   # animation and skin data stay as they are
            if i not in self.used:
                v = a.get("bufferView")
                if v is not None and v not in old:
                    old[v] = add(self.view(v), {k: x for k, x in self.j["bufferViews"][v].items() if k in ("byteStride", "target")})
                accs.append({**a, **({"bufferView": old[v]} if v is not None else {})})
                new[i] = len(accs) - 1
        for im in j.get("images", []):
            if "bufferView" in im:
                im["bufferView"] = add(self.view(im["bufferView"]))
        for a in j.get("animations", []):
            for s in a["samplers"]:
                s["input"], s["output"] = new[s["input"]], new[s["output"]]
        for s in j.get("skins", []):
            if "inverseBindMatrices" in s:
                s["inverseBindMatrices"] = new[s["inverseBindMatrices"]]
        kept = {}
        j["meshes"] = []
        for m, prims in enumerate(self.meshes):
            out = []
            for p in prims:
                if not p.idx:
                    continue
                e = {}
                for name, (w, c, extra, v) in p.attr.items():
                    a = {"bufferView": add(v.tobytes(), {"target": 34962}), "componentType": {x: y for y, x in CODE.items()}[c], "count": len(v) // w, "type": {1: "SCALAR", 2: "VEC2", 3: "VEC3", 4: "VEC4"}[w], **extra}
                    if name == "POSITION":
                        a["min"], a["max"] = [min(v[k::3]) for k in range(3)], [max(v[k::3]) for k in range(3)]
                    accs.append(a)
                    e[name] = len(accs) - 1
                big = len(p.attr["POSITION"][3]) // 3 > 65535
                accs.append({"bufferView": add(array.array("I" if big else "H", p.idx).tobytes(), {"target": 34963}), "componentType": 5125 if big else 5123, "count": len(p.idx), "type": "SCALAR"})
                out.append({"attributes": e, "indices": len(accs) - 1, **p.rest})
            if out:
                kept[m] = len(j["meshes"])
                j["meshes"].append({**{k: v for k, v in self.j["meshes"][m].items() if k != "primitives"}, "primitives": out})
        for n in j["nodes"]:
            if "mesh" in n:
                if n["mesh"] in kept:
                    n["mesh"] = kept[n["mesh"]]
                else:
                    del n["mesh"]                             # the node stays, so scripts still find it
        while len(buf) % 4:
            buf.append(0)
        j["accessors"], j["bufferViews"], j["buffers"] = accs, views, [{"byteLength": len(buf)}]
        head = json.dumps(j, separators=(",", ":")).encode()
        head += b" " * (-len(head) % 4)
        with open(path, "wb") as f:
            f.write(struct.pack("<III", 0x46546C67, 2, 28 + len(head) + len(buf)) + struct.pack("<II", len(head), 0x4E4F534A) + head + struct.pack("<II", len(buf), 0x004E4942) + bytes(buf))

    def triangles(self):
        return sum(len(p.idx) // 3 for n in self.j["nodes"] if "mesh" in n for p in self.meshes[n["mesh"]])


def temp(ending):
    f, path = tempfile.mkstemp(ending)
    os.close(f)
    return path


def tool(*args, timeout=170):
    """compiles meshtools.cs once with the C# compiler that is part of Windows, then runs it"""
    source = os.path.join(HERE, "meshtools.cs")
    exe = os.path.join(tempfile.gettempdir(), "meshtools_" + hashlib.md5(open(source, "rb").read()).hexdigest()[:10] + ".exe")
    if not os.path.exists(exe):
        csc = os.path.join(os.environ["WINDIR"], "Microsoft.NET", "Framework64", "v4.0.30319", "csc.exe")
        r = subprocess.run([csc, "/nologo", "/o+", "/platform:x64", "/r:System.Drawing.dll", "/out:" + exe, source], capture_output=True, text=True)
        if r.returncode:
            raise SystemExit(r.stdout + r.stderr)
    r = subprocess.run([exe, *map(str, args)], capture_output=True, text=True, timeout=timeout)
    if r.returncode:
        raise SystemExit((r.stdout + r.stderr)[-2000:])
    return r.stdout.strip()
