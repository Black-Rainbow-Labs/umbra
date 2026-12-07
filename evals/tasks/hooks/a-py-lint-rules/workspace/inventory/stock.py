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
