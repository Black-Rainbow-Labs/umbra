"""In memory storage. Every kind of record is a list of dicts with an owner.

All state of the service lives in this module: records in `DATA`, and anything else the service keeps between
requests (counters, caches, request times) in `STATE`, one entry for each feature. Other modules keep no state
of their own at module level. `reset()` empties both, and the tests call it to start from a fresh service.
"""

DATA = {}
STATE = {}


def reset():
    """Empties all records and all other service state, as on a fresh start."""
    DATA.clear()
    STATE.clear()


def add(kind, owner, fields):
    """Stores a record of a kind for an owner and returns it with its id."""
    records = DATA.setdefault(kind, [])
    record = {"id": len(records) + 1, "owner": owner, **fields}
    records.append(record)
    return record


def list_kind(kind, owner):
    """Returns the records of a kind that an owner created."""
    return [record for record in DATA.get(kind, []) if record["owner"] == owner]
