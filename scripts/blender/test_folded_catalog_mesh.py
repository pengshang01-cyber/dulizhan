"""无需运行 Blender 即可核对实物尺寸、折回的纸面和薄杯口。"""
import unittest
from math import atan2, cos, hypot, pi, sin
from folded_catalog_mesh import fluted_rows, rolled_rows


def circle(form, style, angle, rx, ry):
    return rx*cos(angle), ry*sin(angle)


def cup(group, count, base, top, height):
    return {"modelMm": {"baseX": base, "baseY": base, "topX": top, "topY": top, "height": height},
            "form":"round", "rimMm": 2*top/69, "pleatPlan":{"group":group, "count":count}}


def span(points, axis):
    coords = [p[axis] for p in points]
    return max(coords)-min(coords)


class CatalogPleatsTest(unittest.TestCase):
    def test_thin_edges_and_fold_count(self):
        for group, count in (("liner",40),("coated",30)):
            rows = fluted_rows(cup(group,count,38,60,32),circle)
            edge = rows[len(rows)//2-1][0]
            valley = [p[2] for p in edge]
            self.assertEqual(count, sum(z<=valley[i-1] and z<valley[(i+1)%len(edge)] for i,z in enumerate(valley)))
            self.assertGreater(span(edge,2),.3)
            self.assertAlmostEqual(span(rows[0][0],0),38)
            self.assertAlmostEqual(span(edge,0),60)
            self.assertAlmostEqual(max(valley),32)
            self.assertEqual(edge[0][2],rows[len(rows)//2][0][0][2])

    def test_rolled_wall_has_returning_paper_and_round_lip(self):
        for base,top,h,count in ((38,50,30,13),(44,58,35,18),(60,80,40,24),(89,103,28,29)):
            spec = str(base) + str(h)
            v = cup("rolled",count,base,top,h)
            v["pleatPlan"].update(sourceKind="factory-spec", referenceSpec=spec)
            paper_edges = set()
            rows = rolled_rows(v, paper_edges=paper_edges)
            self.assertEqual(len(paper_edges), count)
            middle = rows[5][0]
            angles = [atan2(y,x) for x,y,_ in middle]
            deltas = [(a-b+pi)%(2*pi)-pi for a,b in zip(angles,angles[-1:]+angles[:-1])]
            self.assertEqual(sum(step<0<=deltas[i-1] for i,step in enumerate(deltas)), count)
            vertices = [p for points,_ in rows for p in points]
            self.assertLess(abs(span(vertices,0)-top),1)
            self.assertLess(abs(span(vertices,2)-h),1)
            self.assertLess(abs(span(rows[0][0],0)-base),1)
            lip = [points[0] for points,_ in rows[11:32]]
            self.assertGreater(span(lip,2),1.5*top/69)
            self.assertGreater(span([(hypot(x,y),) for x,y,_ in lip],0),1.5*top/69)

    def test_single_sided_foil_wraps_over_rim(self):
        v = cup("rolled",13,38,50,30)
        paper = rolled_rows(v)
        foil = rolled_rows(v,metallic_lining=True)
        self.assertEqual(foil[:11],paper[:11])
        self.assertTrue(all(side==1 for _,side in foil[11:]))
        # 白色外壁不被金色内衬穿过，单面金的口圈露出与里侧相同的金面。
        for (x,y,_),(a,b,_) in zip(foil[-5][0],paper[-5][0]):
            self.assertLess(hypot(x,y),hypot(a,b))


if __name__=="__main__":
    unittest.main()
