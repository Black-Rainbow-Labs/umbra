import unittest
from datetime import date
from decimal import Decimal

import billing


class InterfaceTests(unittest.TestCase):
    def setUp(self):
        billing.reset_state()

    def test_allocate_adds_up(self):
        parts = billing.allocate_money(billing.money("10.00"), [1, 1, 1])
        self.assertEqual([p.amount for p in parts], [Decimal("3.34"), Decimal("3.33"), Decimal("3.33")])
        self.assertEqual(billing.sum_money(parts).amount, Decimal("10.00"))

    def test_parse_forms(self):
        self.assertEqual(billing.parse_money("EUR 5.5"), billing.money("5.50", "EUR"))
        self.assertEqual(billing.parse_money("-12.50 GBP"), billing.money("-12.50", "GBP"))
        with self.assertRaises(billing.MoneyError):
            billing.parse_money("USD $5")

    def test_format_styles(self):
        m = billing.money("-1234.5")
        self.assertEqual(billing.format_money(m, "plain"), "-1,234.50")
        self.assertEqual(billing.format_money(m, "plain", thousands=False), "-1234.50")
        self.assertEqual(billing.format_money(billing.money("1500", "JPY"), "symbol"), "JPY 1,500")
        self.assertEqual(billing.format_money(billing.money("2", "KWD"), "plain"), "2.000")

    def test_cross_rate_goes_through_usd(self):
        self.assertEqual(billing.get_rate("EUR", "GBP"), Decimal("0.79") / Decimal("0.92"))
        result = billing.convert_money(billing.money("100", "EUR"), "JPY")
        self.assertEqual(result.currency, "JPY")
        self.assertEqual(result.amount, Decimal("16435"))

    def test_set_rate_sets_inverse(self):
        billing.set_rate("USD", "CAD", "2")
        self.assertEqual(billing.get_rate("CAD", "USD"), Decimal("0.50000000"))

    def test_tax_breakdown_and_effective_rate(self):
        lines = [
            billing.LineItem("A", "a", 1, billing.money("100")),
            billing.LineItem("B", "b", 1, billing.money("100"), "reduced"),
        ]
        breakdown = billing.tax_breakdown(lines, "DE")
        self.assertEqual(breakdown["standard"].amount, Decimal("19.00"))
        self.assertEqual(breakdown["reduced"].amount, Decimal("7.00"))
        self.assertEqual(billing.total_tax(lines, "DE").amount, Decimal("26.00"))
        self.assertEqual(billing.effective_rate(lines, "DE"), Decimal("0.13"))

    def test_reverse_charge(self):
        self.assertTrue(billing.reverse_charge_applies("DE", "FR", True))
        self.assertFalse(billing.reverse_charge_applies("DE", "DE", True))
        self.assertFalse(billing.reverse_charge_applies("DE", "FR", False))
        self.assertFalse(billing.reverse_charge_applies("GB", "FR", True))

    def test_coupons_percent_fixed_and_limits(self):
        lines = [billing.LineItem("A", "a", 2, billing.money("50"))]
        billing.register_coupon(billing.Coupon("TEN", "percent", Decimal(10)))
        billing.register_coupon(billing.Coupon("OFF30", "fixed", Decimal(30), min_subtotal=Decimal(200)))
        billing.register_coupon(billing.Coupon("OLD", "percent", Decimal(50), expires=date(2020, 1, 1)))
        today = date(2024, 5, 1)
        self.assertEqual(billing.discount_amount(billing.get_coupon("ten"), lines, today).amount, Decimal("10.00"))
        self.assertEqual(billing.discount_amount(billing.get_coupon("OFF30"), lines, today).amount, Decimal("0.00"))
        self.assertEqual(billing.coupon_problem(billing.get_coupon("OFF30"), billing.money("100"), today), "subtotal below minimum")
        self.assertEqual(billing.coupon_problem(billing.get_coupon("OLD"), billing.money("100"), today), "expired")

    def test_stacking_only_stackable(self):
        lines = [billing.LineItem("A", "a", 1, billing.money("100"))]
        billing.register_coupon(billing.Coupon("A5", "percent", Decimal(5), stackable=True))
        billing.register_coupon(billing.Coupon("B5", "percent", Decimal(5), stackable=True))
        billing.register_coupon(billing.Coupon("C20", "percent", Decimal(20)))
        total, used = billing.apply_coupons(lines, ["A5", "C20", "B5"], date(2024, 5, 1))
        self.assertEqual((total.amount, used), (Decimal("10.00"), ["A5", "B5"]))

    def test_volume_and_bundle(self):
        self.assertEqual(billing.volume_discount(9), Decimal(0))
        self.assertEqual(billing.volume_discount(10), Decimal("0.05"))
        self.assertEqual(billing.volume_discount(75), Decimal("0.10"))
        lines = [billing.LineItem("A", "a", 1, billing.money("40")), billing.LineItem("B", "b", 1, billing.money("60"))]
        self.assertEqual(billing.bundle_discount(lines, ["A", "B"], 10).amount, Decimal("10.00"))
        self.assertEqual(billing.bundle_discount(lines, ["A", "C"], 10).amount, Decimal("0.00"))

    def test_invoice_with_coupon_totals(self):
        billing.register_coupon(billing.Coupon("SAVE10", "percent", Decimal(10)))
        invoice = billing.create_invoice("Acme", "USD", "DE", issued=date(2024, 1, 10))
        billing.add_line(invoice, "A", "Widget", 3, "19.99")
        billing.add_line(invoice, "B", "Book", 2, "10.00", "reduced", 10)
        invoice.coupons = ["save10"]
        totals = billing.invoice_totals(invoice, date(2024, 1, 11))
        self.assertEqual([totals[k].amount for k in ("subtotal", "discount", "tax", "total")], [Decimal("77.97"), Decimal("7.80"), Decimal("11.38"), Decimal("81.55")])

    def test_due_late_fee_and_aging(self):
        invoice = billing.create_invoice("Acme", "USD", "NONE", terms="net15", issued=date(2024, 1, 1))
        billing.add_line(invoice, "A", "Work", 1, "200")
        billing.finalize_invoice(invoice)
        self.assertEqual(billing.due_date(invoice), date(2024, 1, 16))
        self.assertEqual(billing.late_fee(invoice, date(2024, 1, 10)).amount, Decimal("0.00"))
        self.assertEqual(billing.late_fee(invoice, date(2024, 2, 20)).amount, Decimal("6.00"))
        self.assertEqual(billing.aging_bucket(invoice, date(2024, 1, 10)), "current")
        self.assertEqual(billing.aging_bucket(invoice, date(2024, 2, 20)), "31-60")
        self.assertEqual(billing.aging_report([invoice], date(2024, 4, 1))["61+"], [invoice.number])

    def test_credit_note_reverses_lines(self):
        invoice = billing.create_invoice("Acme", "USD", "NONE", issued=date(2024, 1, 1))
        billing.add_line(invoice, "A", "Work", 2, "50")
        billing.add_line(invoice, "B", "Other", 1, "5")
        note = billing.credit_note(invoice, ["A"])
        self.assertEqual(note.number, "CRN-00001")
        self.assertEqual(billing.invoice_totals(note)["total"].amount, Decimal("-100.00"))

    def test_draft_only_edits_and_void(self):
        invoice = billing.create_invoice("Acme", "USD", "NONE", issued=date(2024, 1, 1))
        billing.add_line(invoice, "A", "Work", 1, "10")
        self.assertEqual(billing.remove_line(invoice, "A"), 1)
        billing.add_line(invoice, "A", "Work", 1, "10")
        billing.finalize_invoice(invoice)
        with self.assertRaises(ValueError):
            billing.add_line(invoice, "B", "More", 1, "10")
        billing.void_invoice(invoice, "mistake")
        self.assertEqual(invoice.status, "void")
        self.assertTrue(invoice.notes.endswith("void: mistake"))

    def test_validation_messages(self):
        invoice = billing.create_invoice("  ", "USD", "ZZ", issued=date(2024, 1, 1))
        problems = billing.validate_invoice(invoice)
        self.assertEqual(problems, ["missing customer", "unknown region ZZ", "no lines"])
        invoice.coupons = ["nope"]
        self.assertIn("unknown coupon nope", billing.validate_invoice(invoice))
        with self.assertRaises(ValueError):
            billing.finalize_invoice(invoice)

    def test_renderings(self):
        invoice = billing.create_invoice("Acme, Inc", "USD", "NONE", issued=date(2024, 1, 1))
        billing.add_line(invoice, "A", "Work", 2, "50")
        csv_text = billing.render_csv([invoice], date(2024, 1, 2))
        self.assertEqual(csv_text.split("\n")[0], "number,customer,status,issued,due,subtotal,discount,tax,total")
        self.assertEqual(csv_text.split("\n")[1], 'INV-00001,"Acme, Inc",draft,2024-01-01,2024-01-31,100.00,0.00,0.00,100.00')
        summary = billing.render_summary([invoice], date(2024, 1, 2))
        self.assertTrue(summary.endswith("Total: $100.00"))
        line = billing.render_line(invoice.lines[0])
        self.assertTrue(line.startswith("Work") and line.endswith("$100.00"))


    def test_convert_invoice_makes_a_new_draft_in_the_other_currency(self):
        billing.set_rate("USD", "EUR", "0.5")
        invoice = billing.create_invoice("Acme", "USD", "NONE", issued=date(2024, 1, 1))
        billing.add_line(invoice, "A", "Work", 2, "50")
        copy = billing.convert_invoice(invoice, "EUR")
        self.assertEqual((copy.number, copy.currency, copy.status), ("INV-00002", "EUR", "draft"))
        self.assertEqual(copy.lines[0].unit_price, billing.money("25.00", "EUR"))
        self.assertEqual(billing.invoice_totals(copy)["total"].amount, Decimal("50.00"))
        self.assertEqual(invoice.currency, "USD")

    def test_describe_invoice(self):
        invoice = billing.create_invoice("Acme", "USD", "NONE", issued=date(2024, 1, 1))
        self.assertEqual(billing.describe_invoice(invoice), "INV-00001 Acme [draft] (no lines)")
        billing.add_line(invoice, "A", "Work", 2, "50")
        text = billing.describe_invoice(invoice)
        self.assertTrue(text.startswith("INV-00001 Acme [draft] Work"))
        self.assertTrue(text.endswith("$100.00"))

    def test_total_above_the_limit_is_a_validation_problem(self):
        invoice = billing.create_invoice("Acme", "USD", "NONE", issued=date(2024, 1, 1))
        billing.add_line(invoice, "A", "Big", 1, "100000.01")
        self.assertEqual(billing.validate_invoice(invoice), ["total above 100000.00"])
        self.assertEqual(billing.MAX_INVOICE_TOTAL, Decimal("100000.00"))
        with self.assertRaises(ValueError):
            billing.finalize_invoice(invoice)


if __name__ == "__main__":
    unittest.main()
