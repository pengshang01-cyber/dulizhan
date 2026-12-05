import unittest

from catalog_pleats import FACTORY_SOURCE, count_for, pleat_group
from catalog_shapes import make_variant


def variant(family, slug, label, dimensions, stock=False):
    item = {"slug": slug}
    size = {"name": {"en": label, "zh": label}}
    row = {
        "row": 5, "dimensions": dimensions, "size": label, "shape": "圆",
        "material": {"zh": "PET 淋膜纸"}, "refined": stock, "grade": 110, "thickness": None,
    }
    return make_variant(row, item, size, family)


class FactoryPleatTests(unittest.TestCase):
    def test_known_rolled_sizes(self):
        for base, height, expected in [(38,30,13), (44,35,18), (50,39,24), (60,40,24), (89,28,29)]:
            with self.subTest(base=base):
                result = count_for("rolled", {"baseDiameter": base, "height": height})
                self.assertEqual(result[:2], (expected, "factory-spec"))

    def test_nearest_bottom_diameter_used_only_for_estimates(self):
        for diameter, reference, count in [(25,"3830",13), (75,"8928",29), (41,"3830",13), (50,"5039",24)]:
            with self.subTest(diameter=diameter):
                result = count_for("rolled", {"baseDiameter": diameter, "height": 100})
                self.assertEqual((result[0], result[1], result[3]), (count, "nearest-base", reference))
        self.assertEqual(count_for("rolled", {})[1], "missing-base")

    def test_family_estimate_keeps_confirmed_dimensions_separate(self):
        for family, slug, expected in [
            ("pleated", "plain-cupcake-liners", 40),
            ("coated", "pet-coated-round-cups", 30),
        ]:
            with self.subTest(slug=slug):
                v = variant(family, slug, "50 x 30", "底径50 高30")
                self.assertEqual(v["pleats"], expected)
                self.assertEqual(v["modelLevel"], "standard")
                self.assertEqual(v["rimMm"], 0)
                self.assertEqual(v["listedMm"], {"baseDiameter": 50, "height": 30})
                self.assertAlmostEqual(v["modelMm"]["topX"], 50 + 30 * 19 / 39, places=3)
                self.assertEqual(v["pleatPlan"]["factorySource"], FACTORY_SOURCE)
                self.assertEqual(v["pleatPlan"]["sourceKind"], "factory-family")

    def test_protected_model_and_other_families(self):
        v = variant("rolled-round", "pet-coated-round-rolled-rim-baking-cups", "5039",
                    "底径50 口径69 高39", stock=True)
        self.assertEqual((v["id"], v["rimMm"], v["pleats"]), ("5039", 2, 24))
        self.assertTrue(v["pleatPlan"]["stockModel"])
        for family, shape in [("rolled-square", "rectangle"), ("coated", "boat"), ("basque", "round")]:
            self.assertIsNone(pleat_group(family, shape))

    def test_missing_dimensions_stay_missing(self):
        v = variant("rolled-round", "rose-gold-round-rolled-rim-cups", "", "")
        self.assertFalse(v["pleatPlan"]["hasSizeEvidence"])
        self.assertEqual(v["listedMm"], {})
        self.assertEqual(v["pleatPlan"]["sourceKind"], "missing-base")
        self.assertIn("请数一下褶子", v["missing"])
        self.assertEqual(v["modelLevel"], "standard")


if __name__ == "__main__":
    unittest.main()
