import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "automation"))

import make_hint_preview as hp


class HintPreviewTest(unittest.TestCase):
    def test_value_in_name(self):
        self.assertTrue(hp.value_in_name("1250", "OptiMat D1250H-MR2-У3"))
        self.assertFalse(hp.value_in_name("85", "OptiMat D1250H-MR2-У3"))
        self.assertFalse(hp.value_in_name("0,1-0,16", "OptiStart MP-32RH-0,16-T2"))
        self.assertTrue(
            hp.value_in_name("0,1-0,16", "GV2ME01 с уставкой расцепителя 0,1-0,16A")
        )
        self.assertTrue(hp.value_in_name("Pt1000, тонкоплёночный", "ATF1-PT1000"))
        self.assertFalse(hp.value_in_name("4", "Контактор LC1E0901B5"))

    def test_archetype(self):
        self.assertEqual(
            hp.archetype(
                "Контактор OptiStart E LC1E0901",
                "Пускорегулирующая аппаратура / Контакторы, пускатели и тепловые реле защиты двигателя",
                "Магнитный пускатель/контактор переменного тока",
                "",
            ),
            "contactor",
        )
        self.assertEqual(
            hp.archetype(
                "Выключатель автоматический OptiMat D1250H",
                "Силовые автоматические выключатели / Автоматические выключатели в литом корпусе",
                "Силовой автоматический выключатель для защиты трансформаторов",
                "Выключатель автоматический",
            ),
            "breaker",
        )
        self.assertEqual(
            hp.archetype(
                "Выключатель автоматический OptiStart MP-32RH",
                "Пускорегулирующая аппаратура / Автоматические выключатели защиты двигателя",
                "Автомат защиты двигателя",
                "Выключатель автоматический",
            ),
            "motor_protection",
        )
        self.assertEqual(
            hp.archetype(
                "Пускатель ПРК32-0,16",
                "Автоматические выключатели защиты двигателя / ПРК Пускатели",
                "Автомат защиты двигателя",
                "",
            ),
            "starter",
        )
        self.assertEqual(
            hp.archetype(
                "Выключатель автоматический модульный OptiDin BM63-3B40-10",
                "Устройства на DIN-рейку / Модульные автоматические выключатели",
                "Модульный автоматический выключатель",
                "",
            ),
            "modular",
        )
        self.assertEqual(
            hp.archetype("АВДТ OptiDin VD63-21C10", "", "АВДТ", ""),
            "rcd",
        )

    def test_contactor_rows(self):
        values = {
            "272": "4",
            "1131": "4",
            "552": "20",
            "146": "46",
            "148": "75",
            "149": "81",
            "51": "IP20",
        }
        rows = hp.build_rows("contactor", "Контактор LC1E0901B5", values)
        self.assertEqual(
            rows,
            [
                ("Мощность P AC3, 380/400 В", "4"),
                ("Ie AC1, 400 В", "20"),
                ("Габариты, мм", "46×75×81"),
                ("IP", "IP20"),
            ],
        )

    def test_breaker_has_no_in_or_poles(self):
        values = {"539": "85", "536": "30", "192": "100", "35": "1250", "28": "3"}
        rows = hp.build_rows("breaker", "OptiMat D1250H", values)
        self.assertEqual(
            rows,
            [
                ("Icu 400 В, кА", "85"),
                ("Ics, % Icu", "100"),
            ],
        )

    def test_breaker_keeps_icu400_when_name_has_100a(self):
        # «100A» в названии — это номинальный ток, а не Icu 400 = 100 кА.
        values = {"539": "100", "536": "20", "192": "100"}
        rows = hp.build_rows("breaker", "OptiMat T125H M 100A 3P", values)
        self.assertEqual(
            rows,
            [
                ("Icu 400 В, кА", "100"),
                ("Ics, % Icu", "100"),
            ],
        )

    def test_modular_only_power_loss(self):
        rows = hp.build_rows("modular", "OptiDin BM63-3B40-10", {"76": "22.5"})
        self.assertEqual(rows, [("Потери мощности, Вт", "22,5")])

    def test_rcd_has_no_hint(self):
        self.assertEqual(hp.build_rows("rcd", "АВДТ VD63", {"156": "10"}), [])


if __name__ == "__main__":
    unittest.main()
