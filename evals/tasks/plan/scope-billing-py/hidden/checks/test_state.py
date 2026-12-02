import unittest
from datetime import date
from decimal import Decimal

import billing


class SharedStateTests(unittest.TestCase):
    def setUp(self):
        billing.reset_state()

    def test_audit_log_collects_entries_from_every_part_in_order(self):
        billing.set_rate("USD", "SEK", "10")
        billing.convert_money(billing.money("5"), "SEK")
        billing.register_coupon(billing.Coupon("X", "percent", Decimal(5)))
        invoice = billing.create_invoice("Acme", "USD", "NONE", issued=date(2024, 1, 1))
        billing.add_line(invoice, "A", "Work", 1, "10")
        invoice.coupons = ["X"]
        billing.finalize_invoice(invoice, date(2024, 1, 2))
        billing.mark_paid(invoice)
        log = billing.get_audit_log()
        self.assertEqual([e["event"] for e in log], ["rate_set", "convert", "coupon_registered", "invoice_created", "coupon_redeemed", "invoice_finalized", "invoice_paid"])
        self.assertEqual([e["seq"] for e in log], list(range(1, 8)))
        log[0]["event"] = "changed"
        self.assertEqual(billing.get_audit_log()[0]["event"], "rate_set")

    def test_reset_state_clears_everything(self):
        billing.set_rate("USD", "SEK", "99")
        billing.register_coupon(billing.Coupon("GONE", "percent", Decimal(5)))
        billing.create_invoice("Acme", "USD", "NONE")
        billing.credit_note(billing.create_invoice("Acme", "USD", "NONE"), [])
        billing.reset_state()
        self.assertEqual(billing.get_audit_log(), [])
        self.assertEqual(billing.get_rate("USD", "SEK"), Decimal("10.45"))
        with self.assertRaises(KeyError):
            billing.get_coupon("GONE")
        self.assertEqual(billing.create_invoice("Acme", "USD", "NONE").number, "INV-00001")
        self.assertEqual(billing.credit_note(billing.create_invoice("Acme", "USD", "NONE"), []).number, "CRN-00001")

    def test_coupon_uses_are_counted_across_invoices(self):
        billing.register_coupon(billing.Coupon("ONCE", "percent", Decimal(10), max_uses=1))
        today = date(2024, 1, 2)
        first = billing.create_invoice("A", "USD", "NONE", issued=date(2024, 1, 1))
        billing.add_line(first, "A", "Work", 1, "100")
        first.coupons = ["once"]
        self.assertEqual(billing.invoice_totals(first, today)["discount"].amount, Decimal("10.00"))
        billing.finalize_invoice(first, today)
        self.assertEqual(billing.coupon_uses("ONCE"), 1)
        second = billing.create_invoice("B", "USD", "NONE", issued=date(2024, 1, 1))
        billing.add_line(second, "A", "Work", 1, "100")
        second.coupons = ["once"]
        self.assertEqual(billing.invoice_totals(second, today)["discount"].amount, Decimal("0.00"))

    def test_rates_set_through_one_function_are_used_by_another(self):
        billing.set_rate("USD", "EUR", "0.5")
        self.assertEqual(billing.convert_money(billing.money("10"), "EUR").amount, Decimal("5.00"))
        self.assertEqual(billing.convert_money(billing.money("10", "EUR"), "USD").amount, Decimal("20.00"))


    def test_converted_invoices_use_the_shared_counter_rates_and_log(self):
        billing.set_rate("USD", "EUR", "0.5")
        invoice = billing.create_invoice("Acme", "USD", "NONE", issued=date(2024, 1, 1))
        billing.add_line(invoice, "A", "Work", 1, "10")
        copy = billing.convert_invoice(invoice, "EUR")
        self.assertEqual(billing.create_invoice("B", "USD", "NONE").number, "INV-00003")
        self.assertEqual([e["event"] for e in billing.get_audit_log()], ["rate_set", "invoice_created", "convert", "invoice_converted", "invoice_created"])
        self.assertEqual(billing.get_audit_log()[3]["number"], copy.number)


if __name__ == "__main__":
    unittest.main()
