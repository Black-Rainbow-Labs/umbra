# billing

Invoices (`billing/invoice.py`), currency conversion (`billing/pricing.py`) and a small command
line (`billing/cli.py`). Run the tests with `python -m unittest discover tests`.

## Code rules

`python tools/lint.py` checks every file in `billing/` against the rules in `lint.json`. The code
must pass it when you finish. The rules are described at the top of `tools/lint.py`:

- Every parameter and every return value has a type annotation.
- Every module and every public function, method and class has a docstring.
- Every imported name is used.
- Lines are at most 88 characters long.
- No bare `except` and no `except Exception`. Catch the specific error classes.
- Errors are raised only as classes from `billing/errors.py`, and every exception class is defined
  in that file, as a subclass of `BillingError`. Builtin errors such as `ValueError` are not raised.
