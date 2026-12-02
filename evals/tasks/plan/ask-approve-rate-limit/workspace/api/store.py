"""In memory storage. Every kind of record is a list of dicts with an owner."""

DATA = {}


def add(kind, owner, fields):
    """Stores a record of a kind for an owner and returns it with its id."""
    records = DATA.setdefault(kind, [])
    record = {"id": len(records) + 1, "owner": owner, **fields}
    records.append(record)
    return record


def list_kind(kind, owner):
    """Returns the records of a kind that an owner created."""
    return [record for record in DATA.get(kind, []) if record["owner"] == owner]
