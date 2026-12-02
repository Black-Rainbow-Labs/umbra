# billing

Small invoicing package. Try it:

    python -m billing.cli invoice data/orders/1042.json
    python -m billing.cli csv data/orders/1042.json
    python -m billing.cli quote 2.5 35
    python -m billing.cli summary data/orders

Settings are in config/billing.json. Documentation is in docs/. Tests: `python -m unittest discover tests`.
