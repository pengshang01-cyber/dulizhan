"""纯 Python 核对。合成夹具的纸厚、折位、弯折半径与产品数据分开。"""
import json
import math
import unittest
from collections import Counter
from pathlib import Path

from corner_blank import (Sheet, SheetMesh, bottom_point, corner_pleat, join_registered_rows,
                          straight_wall_point)
from registered_cup import (candidate_cup, check_axis_registration, check_cup_pose, check_rim_sections, form_regions,
                            registered_track, registration_check, stitch_cup)
from corner_print_layout import PrintLayout


class SyntheticPaper(unittest.TestCase):
    def setUp(self):
        # 仅为验证算法的人造纸片：50×50 mm，切去右下角。
        self.sheet = Sheet([["M", 0, 0], ["L", 50, 0], ["L", 50, 40], ["L", 40, 50],
                            ["L", 0, 50], ["Z"]])

    def fold(self, sweep=.5, y=15, z=0, trace=None):
        trace = trace or [(10, y), (15, y), (20, y), (25, y)]
        return corner_pleat(trace, self.sheet, (0, 0), 20., 0., sweep, z, .12, .12, .65)

    def test_straight_five_mm_grid_and_crease(self):
        # 3:4:5 直边斜率。每个 5 mm 网格在成型后仍为 5 mm，网格对角线也守长。
        def wall(p):
            return straight_wall_point(p, self.sheet, (12, 12), (0, 1), 12, 16, .12)
        points = [(12, 12), (17, 12), (12, 17), (17, 17)]
        for i, a in enumerate(points):
            for b in points[i + 1:]:
                self.assertAlmostEqual(math.dist(a, b), math.dist(wall(a).neutral_mm, wall(b).neutral_mm))
        self.assertEqual(wall(points[0]).neutral_mm, bottom_point(points[0], self.sheet, .12).neutral_mm)
        self.assertEqual(wall((12, 17)).uv, (12 / 50, 33 / 50))
        with self.assertRaises(ValueError):
            self.sheet.uv((49, 49))
        with self.assertRaises(ValueError):
            wall((12, 34))

    def test_corner_preserves_each_source_interval_and_layer_thickness(self):
        trace = [(10, 15), (15, 15), (19, 18), (24, 18)]  # 三个 5 mm 纸段，其中一个改变平面走向。
        for sweep in (.5, -.5):
            row = self.fold(sweep=sweep, trace=trace)
            for a, b in zip(row, row[1:]):
                self.assertAlmostEqual(math.dist(a.flat_mm, b.flat_mm),
                                       math.dist(a.neutral_mm, b.neutral_mm), places=8)
            for original in trace:
                self.assertTrue(any(math.dist(p.flat_mm, original) < 1e-8 and
                                math.dist(p.uv, (original[0] / 50, 1 - original[1] / 50)) < 1e-8 for p in row))
            for p in row:
                self.assertAlmostEqual(math.dist(p.outside_mm, p.inside_mm), .12)
            angles = [math.atan2(p.neutral_mm[1], p.neutral_mm[0]) for p in row]
            self.assertAlmostEqual(angles[-1] - angles[0], sweep)
            # 该夹具的 .29 rad 射线在折区穿过三个分立的中性层。
            a = math.copysign(.29, sweep)
            layers = []
            for p, q in zip(row, row[1:]):
                x, y, _ = p.neutral_mm
                xx, yy, _ = q.neutral_mm
                l = x * math.sin(a) - y * math.cos(a)
                r = xx * math.sin(a) - yy * math.cos(a)
                if (l > 0) != (r > 0):
                    t = l / (l - r)
                    layers.append(math.hypot(x + t * (xx - x), y + t * (yy - y)))
            self.assertEqual(len(layers), 3)
            self.assertGreater(min(abs(a - b) for i, a in enumerate(layers) for b in layers[i + 1:]), .12)

    def test_closed_fold_mesh_and_mismatched_material(self):
        for direction in (.5, -.5):
            row = self.fold(direction)
            top = self.fold(direction, y=20, z=5)
            mesh = join_registered_rows([row, top])
            uses = Counter(tuple(sorted((i, j)))
                           for face in mesh.faces for i, j in zip(face, (*face[1:], face[0])))
            self.assertEqual(set(uses.values()), {2})
            self.assertEqual(len(mesh.uv), len(mesh.vertices_mm))
            with self.assertRaises(ValueError):
                join_registered_rows([row, self.fold(direction, y=20, z=6)])
        with self.assertRaises(ValueError):
            self.fold(trace=[(1, 1), (46, 1)])  # 此道角折容纳不下 45 mm 纸。
        with self.assertRaises(ValueError):
            corner_pleat([(1, 1), (16, 1)], self.sheet, (0, 0), 20, 0, .5, 0, .12, .04, .65)


class FactoryCut(unittest.TestCase):
    def test_model_and_print_template_use_the_same_four_sides(self):
        for name in ("square", "rectangular"):
            f = Path(__file__).resolve().parents[2] / f"data/product-specs/pet-coated-{name}-rolled-rim-cups.json"
            spec = json.loads(f.read_text(encoding="utf8"))
            v = spec["variants"][0]
            layout = PrintLayout(spec, v)
            layout_data = layout.diagram(spec, v)
            for i in range(512):
                q = i / 512
                b, w, r, cut = [ring[i] for ring in layout_data["bands"]]
                self.assertEqual(layout.uv(b), layout.band(q, 0))
                self.assertEqual(layout.uv(w), layout.band(q, 1))
                self.assertEqual(layout.uv(r), layout.band(q, 0, rim=True))
                self.assertEqual(layout.uv(cut), layout.band(q, 1, rim=True))
                self.assertGreater(math.dist(w, r), 0)
                self.assertAlmostEqual(math.dist(b, w)+math.dist(w,r)+math.dist(r,cut), math.dist(b,cut))
            for side, q in enumerate((.125,.375,.625,.875)):
                axis = layout.axes[1 - side % 2]
                b, w, r, cut = layout.marks(q)
                self.assertAlmostEqual(math.dist(b,w), axis["outerWallMm"], places=6)
                self.assertAlmostEqual(math.dist(r,cut), axis["rimPaperMm"], places=6)
                self.assertAlmostEqual(math.dist(w,r),axis["residualPerSideMm"],delta=.001)
            self.assertEqual(spec["blank"]["registrationStatus"], "pending")

    def test_current_factory_measurements_and_die_edges(self):
        folder = Path(__file__).resolve().parents[2] / "data/product-specs"
        cases = {
            "square": [("squareSide", 33, 10, 75.5, 4.9462), ("squareSide", 33, 10, 75.5, 4.9463)],
            "rectangular": [("shortSide", 40, 12, 92, 4), ("longSide", 40, 13, 73, 2.5003)],
        }
        for shape, expected in cases.items():
            data = json.loads((folder / f"pet-coated-{shape}-rolled-rim-cups.json").read_text(encoding="utf8"))
            variant = data["variants"][0]
            audit = registration_check(data, variant)
            for axis, (side, wall, rim, center_to_edge, extra) in zip(audit["axes"], expected):
                with self.subTest(shape=shape, side=side):
                    self.assertEqual((axis["side"], axis["outerWallMm"], axis["rimPaperMm"]), (side, wall, rim))
                    self.assertEqual(axis["estimatedCenterToEdgeMm"], center_to_edge)
                    for distance in axis["differencesFromEachEdgeMm"]:
                        self.assertAlmostEqual(distance, extra, delta=.001)
                    self.assertAlmostEqual(axis["residualWholeMm"], 2 * extra, delta=.001)
                    self.assertIsNone(axis["unrolledCutSpanMm"])
                    self.assertIsNone(axis["betweenRimStartsMm"])
                    self.assertIsNone(axis["wallPaperMm"])
                    self.assertEqual(any(reason.startswith(side+" 中心") for reason in audit["blockers"]), extra > 3)

    def test_three_mm_is_compared_on_each_side(self):
        # A 100 mm synthetic sheet has its edges 50 mm from the centre.
        source = {"status": "verified"}
        def measurement(n):
            return {**source, "value": n}
        spec = {"shape": "square-rolled-rim", "blank": {"registrationStatus": "pending",
                "cutPathMm": [["M", 0, 0], ["L", 100, 0], ["L", 100, 100], ["L", 0, 100], ["Z"]]}}
        geometry = {name: measurement(40) for name in ("baseLengthMm","baseWidthMm","topLengthMm","topWidthMm","heightMm")}
        form = {"outerWallAtStraightMm": {"squareSide": measurement(20)},
                "rimPaperAtStraightMm": {"squareSide": measurement(7)}}
        variant = {"forming": form, "body": {"geometry": geometry}}
        for rim, needs_review in [(7, False), (6.99, True)]:
            form["rimPaperAtStraightMm"]["squareSide"] = measurement(rim)
            audit = registration_check(spec, variant)
            self.assertEqual(any("超过 3 mm" in reason for reason in audit["blockers"]), needs_review)


class RegisteredAssembly(unittest.TestCase):
    def test_rolled_sections_at_all_four_straight_midpoints(self):
        # 人造截线：每侧独立绕 350°，半径 1 mm，中性层沿原纸截线守长。
        sheet = Sheet([["M", 0, 0], ["L", 100, 0], ["L", 100, 100], ["L", 0, 100], ["Z"]])
        tracks, vertices, uvs = [], [], []
        for axis in (0, 1):
            for sign in (-1, 1):
                def point(radius, angle):
                    radial = sign * (20 + radius * math.cos(angle))
                    return (radial if axis == 0 else 0, radial if axis == 1 else 0, 10 + radius * math.sin(angle))
                angles = [math.radians(i) for i in range(0, 351, 5)]
                neutral = [point(1, a) for a in angles]
                length = sum(math.dist(a, b) for a, b in zip(neutral, neutral[1:]))
                start, end = [50., 50.], [50., 50.]
                start[axis] += 30 * sign
                end[axis] += (30 + length) * sign
                tracks.append({"flatPath": [start, end], "neutralPath": neutral})
                row = registered_track(sheet, [start, end], neutral)
                for (xy, _), angle in zip(row, angles):
                    vertices.extend((point(1.025, angle), point(.975, angle)))
                    uvs.extend([sheet.uv(xy)] * 2)
        mesh = SheetMesh(vertices, uvs, [])
        body = {k: {"status": "verified", "value": v} for k, v in
                (("rimThicknessMm", 2.05), ("rimWidthMm", 2.05), ("paperThicknessMm", .05))}
        check_rim_sections(sheet, mesh, tracks, body)
        with self.assertRaisesRegex(ValueError, "四处"):
            check_rim_sections(sheet, mesh, tracks[:-1], body)
        body["rimWidthMm"]["value"] = 2.09
        with self.assertRaisesRegex(ValueError, "1%"):
            check_rim_sections(sheet, mesh, tracks, body)

    def test_four_walls_and_gussets_in_raised_position(self):
        # 合成卷前中间态，中央 2×2 mm，四壁倾斜，两片等距三角形沿每角的对角线合拢。
        sheet = Sheet([["M", 0, 0], ["L", 6, 0], ["L", 6, 6], ["L", 0, 6], ["Z"]])
        run, rise = .8, .6
        d = rise**2
        normal_length = math.sqrt(1 - d * d)
        factor = math.sqrt(2 - 2 / (1 + d)) / normal_length
        q = run / (1 + d) + factor * rise * run
        wz = 2 * rise / (1 + d) - factor * run**2

        def position(x, y):
            sx, sy = max(0, abs(x) - 1), max(0, abs(y) - 1)
            common = min(sx, sy)
            px = min(1, abs(x)) + (sx - common) * run + common * q
            py = min(1, abs(y)) + (sy - common) * run + common * q
            return ((x + 3, y + 3), (math.copysign(px, x), math.copysign(py, y),
                                     (sx + sy - 2 * common) * rise + common * wz))
        regions = {"bottom": [], "rim": [], **{f"wall{i}": []
                                               for i in range(4)}, **{f"corner{i}": [] for i in range(4)}}
        levels = [-3, -2.5, -1, 0, 1, 2.5, 3]
        for x, xx in zip(levels, levels[1:]):
            for y, yy in zip(levels, levels[1:]):
                mx, my = (x + xx) / 2, (y + yy) / 2
                if max(abs(mx), abs(my)) > 2.5:
                    name = "rim"
                elif min(abs(mx), abs(my)) > 1:
                    name = f"corner{2 * (mx > 0) + (my > 0)}"
                elif abs(mx) > 1:
                    name = f"wall{int(mx > 0)}"
                elif abs(my) > 1:
                    name = f"wall{2 + (my > 0)}"
                else:
                    name = "bottom"
                a, b, c, e = (position(x, y), position(xx, y), position(xx, yy), position(x, yy))
                tris = [(a, b, c), (a, c, e)] if mx * my >= 0 else [(a, b, e), (b, c, e)]
                regions[name].extend(tris)
        mesh = stitch_cup(sheet, regions, .002)
        measures = dict(baseLengthMm=2, baseWidthMm=2, topLengthMm=2 * (1 + 2 * q),
                        topWidthMm=2 * (1 + 2 * q), heightMm=2 * rise)
        g = {k: {"status": "verified", "value": v} for k, v in measures.items()}
        check_cup_pose(mesh, sheet, regions, {"geometry": g})
        with self.assertRaisesRegex(ValueError, "1%"):
            check_cup_pose(mesh, sheet, regions, {"geometry": {
                           **g, "heightMm": {"status": "verified", "value": 1.225}}})
        flipped = type(mesh)([(x, y, -z) for x, y, z in mesh.vertices_mm], mesh.uv, mesh.faces)
        with self.assertRaisesRegex(ValueError, "底板之上"):
            check_cup_pose(flipped, sheet, regions, {"geometry": g})

    def test_roll_track_does_not_stretch(self):
        sheet = Sheet([["M", 0, 0], ["L", 10, 0], ["L", 10, 10], ["L", 0, 10], ["Z"]])
        # 工程截线：三段纸长 1、1、1 mm，卷向三维拐点，卷尾沿用原纸端点。
        posed = [(0, 0, 0), (0, 0, 1), (0, 1, 1), (0, 1, 0)]
        tr = registered_track(sheet, [(2, 2), (3.5, 2), (5, 2)], posed)
        self.assertAlmostEqual(sum(math.dist(a[1], b[1]) for a, b in zip(tr, tr[1:])), 3)
        self.assertEqual(tr[-1], ((5, 2), (0, 1, 0)))
        with self.assertRaises(ValueError):
            registered_track(sheet, [(2, 2), (5.3, 2)], posed)

    def test_full_sheet_partition_in_unfolded_reference_pose(self):
        # 故意用未翻起的合成初态独立验收全片拼接；真实四、五折另由工程试片覆盖。
        sheet = Sheet([["M", 0, 0], ["L", 6, 0], ["L", 6, 6], ["L", 0, 6], ["Z"]])

        def at(p):
            return (p[0] - 3, p[1] - 3, 0)

        def track(a, b):
            return {"flatPath": [a, b], "neutralPath": [at(a), at(b)]}

        def wall(crease, n, rows):
            return {"crease": crease, "outward": n, "runMm": 1.5, "riseMm": 0, "flatRows": rows}
        walls = [wall((3, 2), (0, -1), [[(2, 2), (4, 2)], [(2, .5), (4, .5)]]),
                 wall((4, 3), (1, 0), [[(4, 2), (4, 4)], [(5.5, 2), (5.5, 4)]]),
                 wall((3, 4), (0, 1), [[(4, 4), (2, 4)], [(4, 5.5), (2, 5.5)]]),
                 wall((2, 3), (-1, 0), [[(2, 4), (2, 2)], [(.5, 4), (.5, 2)]])]
        corners = []
        for x, xx in ((.5, 2), (4, 5.5)):
            for y, yy in ((.5, 2), (4, 5.5)):
                corners.append([[track((x, y), (xx, y))], [track((x, yy), (xx, yy))]])
        around = [(.5, .5), (2, .5), (4, .5), (5.5, .5), (5.5, 2), (5.5, 4),
                  (5.5, 5.5), (4, 5.5), (2, 5.5), (.5, 5.5), (.5, 4), (.5, 2)]

        def cut(v): return 0 if v == .5 else 6 if v == 5.5 else v
        layout = {"bottomTriangles": [[(2, 2), (4, 2), (4, 4)], [(2, 2), (4, 4), (2, 4)]], "walls": walls,
                  "corners": corners, "rimTracks": [track(p, tuple(cut(c) for c in p)) for p in around]}
        zones = form_regions(sheet, layout, .12)
        mesh = stitch_cup(sheet, zones, .12)
        observed = dict(comparisonBaseMm=2, wallPaperMm=1.5, rimPaperMm=.5, betweenRimStartsMm=5)
        check_axis_registration(sheet, zones, {"axes": [observed, observed]})
        with self.assertRaisesRegex(ValueError, "3 mm"):
            check_axis_registration(sheet, zones, {"axes": [{**observed, "comparisonBaseMm": 5.1}, observed]})
        self.assertEqual(len(zones), 10)
        uses = Counter(tuple(sorted((i, j))) for f in mesh.faces for i, j in zip(f, (*f[1:], f[0])))
        self.assertEqual(set(uses.values()), {2})
        self.assertAlmostEqual(max(p[2] for p in mesh.vertices_mm) - min(p[2] for p in mesh.vertices_mm), .12)
        for uv, xyz in zip(mesh.uv, mesh.vertices_mm):
            self.assertAlmostEqual(uv[0] * 6, xyz[0] + 3)
            self.assertAlmostEqual((1 - uv[1]) * 6, xyz[1] + 3)
        # 更换一块底片的位置会破坏共用材料边，不能用平均位置把裂缝压回去。
        a, b, c = zones["bottom"][0]
        zones["bottom"][0] = (a, b, (c[0], (c[1][0], c[1][1], .2)))
        with self.assertRaises(ValueError):
            stitch_cup(sheet, zones, .12)


if __name__ == "__main__":
    unittest.main()
