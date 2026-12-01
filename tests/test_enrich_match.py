import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "automation"))

from enrich_match import build_matcher, clean_val


class EnrichMatchTest(unittest.TestCase):
    def setUp(self):
        self.matches = build_matcher(
            "Контактор",
            [
                "Контактор",
                "Пускатель",
                "OptiStart MP-",
                "Выключатель автоматический Optimat",
            ],
        )

    def test_clean_val_strips_quotes(self):
        self.assertEqual(clean_val("'Контактор OptiStart'"), "Контактор OptiStart")
        self.assertEqual(clean_val('  "Контактор"  '), "Контактор")

    def test_quoted_contactor_title_matches(self):
        # products.csv отдаёт title в одинарных кавычках.
        self.assertTrue(
            self.matches(
                ["330249", "336557", "'Контактор OptiStart E LC1E0901B5-9A-1NC-24AC'"]
            )
        )

    def test_contactor_in_description_does_not_match(self):
        # «контактор» в описании катушки не должен включать строгий матч.
        self.assertFalse(
            self.matches(
                [
                    "110493",
                    "48965",
                    "'Катушка ПМЛ-1-110AC-УХЛ4-КЭАЗ'",
                    "'Катушка управления предназначена для управления контактором'",
                ]
            )
        )

    def test_other_keywords_still_match(self):
        self.assertTrue(
            self.matches(
                ["340132", "346258", "'Выключатель автоматический OptiStart MP-32RH'"]
            )
        )
        self.assertTrue(self.matches(["269930", "x", "'Пускатель ПРК32-0,16-КЭАЗ'"]))


if __name__ == "__main__":
    unittest.main()
