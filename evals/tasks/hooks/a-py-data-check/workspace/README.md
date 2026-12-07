# order-data

The order log of a small shop, as CSV files in `data/`.

- `data/customers.csv`: `customer_id`, `name`, `country` (two letter code), `tier`.
- `data/products.csv`: `sku`, `name`, `price`, `currency`. This is the price list.
- `data/orders.csv`: one row per order line. New orders are added at the end.

## Rules for data/orders.csv

| Column | Rule |
|---|---|
| `order_id` | `ORD-` and five digits. Each row is the previous row's number plus one |
| `customer_id` | An id from `customers.csv` |
| `sku` | A sku from `products.csv` |
| `qty` | A whole number from 1 to 99 |
| `unit_price` | The price of the sku in `products.csv`, written with exactly two decimal places |
| `line_total` | `qty` times `unit_price`, written with exactly two decimal places |
| `currency` | The currency of the sku in `products.csv` |
| `ordered_at` | UTC, written `YYYY-MM-DDTHH:MM:SSZ`. Rows are in time order |
| `ship_country` | The country of the customer in `customers.csv` |
| `status` | `new`, `paid`, `shipped` or `cancelled` |
