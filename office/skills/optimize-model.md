# Optimise a model for a game

Goal: the fewest triangles, vertices and draw calls at which a player sees no difference. Work in this order, because the first steps save the most and cost the least looks. Tools are in the same folder as this file. They need Python and Windows, and the first lines of each say how to use it:

| Tool | Job |
|---|---|
| `check_model.py` | counts triangles, vertices and draw calls, and lists the most expensive parts |
| `simplify.py` | takes out needless rows and slivers within a tolerance in millimetres |
| `hidden.py` | removes triangles nobody can ever see, with doors and lids open too. Give it the player's eye positions |
| `preview.py` | pictures from fixed cameras, also as wireframe, for old next to new |

Run `simplify.py` before `hidden.py`. Both write a new file, so the original stays.

## 1. Measure
`python check_model.py model.glb --max LIMIT` shows triangles, vertices, draw calls and the most expensive parts. Write the numbers down: they go in the report. Render the original from the check views of step 7 and keep the pictures.

## 2. Set the limits
| Kind | Game version | LOD1 | LOD2 | Draw calls |
|---|---|---|---|---|
| Hero vehicle with interior, phone | 50,000 to 60,000 | 20,000 | 6,000 | moving parts + 5 |
| Vehicle without interior, phone | 15,000 to 25,000 | 8,000 | 2,500 | moving parts + 3 |
| Character, phone | 10,000 to 20,000 | 5,000 | 1,500 | 1 to 3 |
| Hero prop | 3,000 to 8,000 | 1,500 | 400 | 1 or 2 |
| Background prop | 100 to 1,500 | a third | - | 1 |

The brief's own numbers win. Below the limit is better: stop only when the next cut would be seen.

## 3. Remove what nobody sees
- Faces inside other parts, undersides that lie on something, backs of trims, inner wheel sides, seat undersides, the engine under a closed cover unless it opens.
- Test it with `hidden.py`, don't guess: from outside, from the seats, and with every door and lid open. Look low from the front afterwards: vents and grilles need something dark behind them, or light shows through. Keep closed parts that throw a shadow on the ground.

## 4. Turn small 3D details into something cheaper
- Printed things (numbers, icons, letters, tyre marks): one small texture on a flat face, never cut out in 3D.
- Stitches, screws and ribs under 5 mm: into the texture, or gone.
- Anything smaller than 2 pixels at its normal viewing distance goes.

## 5. Spend triangles on the outline only
- Round things, steps around: 24 to 32 for a wheel or steering wheel rim, 12 to 16 for knobs and lamps, 6 to 8 for tubes, 5 or 6 for thin trims and piping.
- Edges: 2 steps on big visible edges, 1 on small ones. Smooth normals do the rest. A flat or evenly curved face needs no rows inside it.
- Soft things (seats, headrests): 8 to 12 sections, and put the rows where it bends.
- Rebuild from the script with a lower detail setting per part. `decimate` is for the last 20 percent and for LODs. Decimating a dense model by half makes ragged edges and slivers.
- Two layers close together (leather on a rim, piping on a seat) cut through each other after simplifying. Make them one surface with different colours in the picture.
- Mirrored and repeated parts (wheels, doors, bolts) share one mesh where the engine allows it.

## 6. Fewer draw calls and vertices
- One opaque material for the whole model: a small palette texture with one 8 x 8 pixel block per material for colour, a second one for metal (red) and smoothness (alpha), a third for glow only if something glows. UVs point at the middle of a block. No mipmaps, no compression, point filter. Then glass, and lamps that switch, as their own materials.
- Join everything that never moves by itself into one mesh. Parts that move stay separate, with their pivots.
- Join points with the same position, normal and UV. Hard edges and UV seams split points, so use them only where they are needed. Check: vertices per position at most 1.4.
- Order triangles for the vertex cache if the export does not do it. Use 16 bit indices for meshes under 65,000 points.

## 7. Prove that it still looks right
- Render old and new from the same cameras: front corner, rear corner, side, driver's eyes, rear seat, wheel close-up, doors open. Put them next to each other and look at both.
- Outlines must not show corners at normal game distance. Look for holes, missing backs, flicker, dark or torn shading.
- Move every moving part to its full travel: removed faces may show up now.
- LOD1 is judged at 10 m, LOD2 at 30 m, on a 1080 pixel high picture.
- If something looks worse, give the triangles back to that part and take them from one nobody notices.

## 8. Hand over
- `name.glb` stays the detailed showroom version. `name_game.glb`, `name_game_LOD1.glb`, `name_game_LOD2.glb`, the same as FBX for Unity, the palette textures, and an import script that sets materials and texture settings.
- Report a table: triangles, vertices, draw calls, materials and file size, before and after, plus what was given up.
- Write down in `lessons.md` what saved the most and what went wrong.
