import unittest
from datetime import date
from decimal import Decimal

import billing


class MoneyTests(unittest.TestCase):
    def setUp(self):
        billing.reset_state()

    def test_money_rounds_half_up(self):
        self.assertEqual(billing.money("1.005").amount, Decimal("1.01"))
        self.assertEqual(billing.money("2.5", "JPY").amount, Decimal("3"))

    def test_parse_and_format(self):
        m = billing.parse_money("$1,200.50")
        self.assertEqual(m, billing.money("1200.50"))
        self.assertEqual(billing.format_money(m), "$1,200.50")
        self.assertEqual(billing.format_money(m, "code"), "USD 1,200.50")

    def test_currency_mismatch(self):
        with self.assertRaises(billing.CurrencyMismatch):
            billing.add_money(billing.money(1, "USD"), billing.money(1, "EUR"))

    def test_split_keeps_every_cent(self):
        parts = billing.split_money(billing.money("100.00"), 3)
        self.assertEqual([p.amount for p in parts], [Decimal("33.34"), Decimal("33.33"), Decimal("33.33")])

    def test_convert_uses_rate(self):
        billing.set_rate("USD", "EUR", "0.5")
        self.assertEqual(billing.convert_money(billing.money("10"), "EUR").amount, Decimal("5.00"))


class TaxTests(unittest.TestCase):
    def test_tax_on_amount(self):
        self.assertEqual(billing.tax_on(billing.money("100"), "DE").amount, Decimal("19.00"))
        self.assertEqual(billing.tax_on(billing.money("119"), "DE", inclusive=True).amount, Decimal("19.00"))

    def test_unknown_region(self):
        with self.assertRaises(billing.MoneyError):
            billing.tax_rate("XX")


class InvoiceTests(unittest.TestCase):
    def setUp(self):
        billing.reset_state()

    def make(self):
        invoice = billing.create_invoice("Acme", "USD", "DE", issued=date(2024, 3, 1))
        billing.add_line(invoice, "A", "Widget", 3, "19.99")
        billing.add_line(invoice, "B", "Book", 2, "10.00", "reduced", 10)
        return invoice

    def test_totals(self):
        totals = billing.invoice_totals(self.make())
        self.assertEqual(totals["subtotal"].amount, Decimal("77.97"))
        self.assertEqual(totals["tax"].amount, Decimal("12.65"))
        self.assertEqual(totals["total"].amount, Decimal("90.62"))

    def test_numbers_increase(self):
        self.assertEqual(self.make().number, "INV-00001")
        self.assertEqual(self.make().number, "INV-00002")

    def test_finalize_and_pay(self):
        invoice = self.make()
        billing.finalize_invoice(invoice)
        self.assertEqual(invoice.status, "final")
        billing.mark_paid(invoice)
        with self.assertRaises(ValueError):
            billing.void_invoice(invoice, "late")

    def test_render_text_mentions_total(self):
        text = billing.render_text(self.make())
        self.assertIn("Total:", text)
        self.assertIn("$90.62", text)


if __name__ == "__main__":
    unittest.main()
