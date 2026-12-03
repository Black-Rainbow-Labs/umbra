"""Error types of the billing package."""


class BillingError(Exception):
    """Base class of every error the billing package raises on purpose."""


class UnknownLineError(BillingError):
    """An invoice has no line with the requested sku."""


class InvalidQuantityError(BillingError):
    """A line quantity is below 1."""


class InvoiceClosedError(BillingError):
    """A closed invoice cannot be changed."""


class UnknownCurrencyError(BillingError):
    """There is no conversion rate for the currency."""
