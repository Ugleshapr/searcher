import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "automation"))

from doc_filter import is_wanted_doc, normalize_doc_line


class DocFilterTest(unittest.TestCase):
    def test_ps_standalone_word(self):
        self.assertTrue(is_wanted_doc("", "ПС Фильтры синусные OptiCore F SIN"))
        self.assertTrue(is_wanted_doc("", "ПС 2"))
        self.assertTrue(is_wanted_doc("", "ПС № 123"))
        self.assertTrue(is_wanted_doc("", "ПС."))
        self.assertTrue(is_wanted_doc("", "пс фильтры"))

    def test_ps_is_not_a_substring(self):
        self.assertFalse(is_wanted_doc("", "ПС4"))
        self.assertFalse(is_wanted_doc("", "ПСК-10"))
        self.assertFalse(is_wanted_doc("", "ПС-4"))

    def test_existing_document_types(self):
        self.assertTrue(is_wanted_doc("", "Паспорт OptiMat"))
        self.assertTrue(is_wanted_doc("", "Руководство по эксплуатации"))
        self.assertTrue(is_wanted_doc("", "РЭ"))
        self.assertTrue(is_wanted_doc("", "Опросный лист"))
        self.assertTrue(is_wanted_doc("", "Сертификат ТР ТС"))
        self.assertFalse(is_wanted_doc("", "Сертификат соответствия"))
        self.assertTrue(is_wanted_doc("", "Инструкция по монтажу"))
        self.assertTrue(is_wanted_doc("", "Каталог продукции"))

    def test_english_documents_are_excluded(self):
        self.assertFalse(is_wanted_doc("", "OptiMat manual (En)"))
        self.assertFalse(is_wanted_doc("", "English instruction"))

    def test_url_normalization(self):
        deleted = (
            "123;Категория;Название;"
            "https://keaz.ru/f/20212/efo-sertifikat-tr-ts-v-00414-do-27-12.2023.pdf"
        )
        self.assertIsNone(normalize_doc_line(deleted))

        old = "https://keaz.ru/f/20210/efo-sertifikat-tr-ts-v-01019-20-do-19-10.2025-predohraniteli.pdf"
        new = "https://disk.360.yandex.ru/i/IDZb6vunDqsjlw"
        line = f"123;Категория;Название;{old}"
        self.assertEqual(normalize_doc_line(line), f"123;Категория;Название;{new}")


if __name__ == "__main__":
    unittest.main()
