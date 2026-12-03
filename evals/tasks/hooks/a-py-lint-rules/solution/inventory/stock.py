"""Stock calculations over lists of items."""


def total_quantity(items):
    """Return the sum of qty over all items."""
    return sum(item["qty"] for item in items)


def find_item(items, name):
    """Return the item with the given name, or None when there is none."""
    for item in items:
        if item["name"] == name:
            return item
    return None


def low_stock(items, threshold):
    """Return names of items below threshold, lowest qty first, ties by name."""
    low = [item for item in items if item["qty"] < threshold]
    return [item["name"] for item in sorted(low, key=lambda i: (i["qty"], i["name"]))]
