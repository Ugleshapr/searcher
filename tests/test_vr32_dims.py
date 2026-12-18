import csv
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "automation"))

import apply_vr32_dims as dims
import make_hint_preview as hp


class Vr32DimsTest(unittest.TestCase):
    def test_overlay_has_all_articles(self):
        rows = dims.load_overlay(ROOT / "automation" / "vr32_dims.csv")
        self.assertEqual(len(rows), 140)
        self.assertEqual(len({r["article"] for r in rows}), 140)
        by_art = {r["article"]: r for r in rows}
        self.assertEqual(by_art["103374"]["width_no"], "160.5")
        self.assertEqual(by_art["103374"]["height_no"], "117")
        self.assertEqual(by_art["103374"]["depth_no"], "72.5")
        self.assertEqual(by_art["103374"]["width_handle"], "176")
        self.assertEqual(by_art["103374"]["height_handle"], "240")
        self.assertEqual(by_art["103374"]["depth_handle"], "175")
        self.assertEqual(by_art["119051"]["width_handle"], "")

    def test_patch_idempotent(self):
        with tempfile.TemporaryDirectory() as td:
            td = Path(td)
            spec = td / "products_spec.csv"
            vals = td / "products_spec_values.csv"
            spec.write_text(
                "spec_id;title;value_type;group_id;group_name;\n"
                "146;'Габариты изделия: Ширина (мм)';'number';8;'Габариты и материалы';\n"
                "148;'Габариты изделия: Высота (мм)';'number';8;'Габариты и материалы';\n"
                "149;'Габариты изделия: Глубина (мм)';'number';8;'Габариты и материалы';\n",
                encoding="utf-8",
            )
            vals.write_text(
                "product_id;spec_id;value;\n"
                "103374;146;'999'\n"
                "103374;35;'100'\n"
                "999999;146;'1'\n",
                encoding="utf-8",
            )
            overlay = ROOT / "automation" / "vr32_dims.csv"

            dims.apply(overlay, spec, vals)
            dims.apply(overlay, spec, vals)

            spec_text = spec.read_text(encoding="utf-8")
            self.assertEqual(spec_text.count("900146;"), 1)
            self.assertEqual(spec_text.count("900148;"), 1)
            self.assertEqual(spec_text.count("900149;"), 1)

            with vals.open(encoding="utf-8") as f:
                rows = list(csv.reader(f, delimiter=";"))
            self.assertEqual(rows[0][0], "product_id")
            pairs = [(r[0], r[1]) for r in rows[1:] if len(r) >= 2]
            self.assertEqual(pairs.count(("103374", "146")), 1)
            self.assertEqual(pairs.count(("103374", "148")), 1)
            self.assertEqual(pairs.count(("103374", "149")), 1)
            self.assertEqual(pairs.count(("103374", "900146")), 1)
            self.assertEqual(pairs.count(("103374", "35")), 1)
            self.assertEqual(pairs.count(("999999", "146")), 1)

            by_pair = {(r[0], r[1]): r[2] for r in rows[1:] if len(r) >= 3}
            self.assertEqual(by_pair[("103374", "146")], "'160.5'")
            self.assertEqual(by_pair[("103374", "148")], "'117'")
            self.assertEqual(by_pair[("103374", "149")], "'72.5'")
            self.assertEqual(by_pair[("103374", "900146")], "'176'")
            self.assertEqual(by_pair[("103374", "900148")], "'240'")
            self.assertEqual(by_pair[("103374", "900149")], "'175'")

    def test_hint_preview_uses_body_dims(self):
        rows = hp.build_rows(
            "disconnector",
            "Выключатель-разъединитель ВР32-31-А30220-100А-УХЛ3-КЭАЗ",
            {
                "42": "660",
                "84": "5",
                "51": "IP00",
                "146": "160.5",
                "148": "117",
                "149": "72.5",
            },
        )
        self.assertIn(("Габариты, мм", "160,5×117×72,5"), rows)


if __name__ == "__main__":
    unittest.main()
