"""Project linter for the Python code in billing/, written with the standard library only.

`python tools/lint.py` checks every .py file under the paths in lint.json and exits 1 when a
rule is broken. The rules are described in README.md:

  require_annotations   every parameter (except self and cls) and every return has an annotation
  require_docstrings    every module and every public function, method and class has a docstring
  no_unused_imports     every imported name is used in the file
  no_broad_except       no bare except and no `except Exception` or `except BaseException`
  max_line_length       no line is longer than this many characters
  exceptions_module     errors are raised only as classes defined in this module, and exception
                        classes are defined only in this module (builtin errors such as ValueError
                        are not raised)
"""

from __future__ import annotations

import ast
import builtins
import json
import os
import sys

BROAD = {"Exception", "BaseException"}


def builtin_exception_names() -> set[str]:
    """Return the names of the builtin exception classes."""
    names = set()
    for name in dir(builtins):
        value = getattr(builtins, name)
        if isinstance(value, type) and issubclass(value, BaseException):
            names.add(name)
    return names


def raised_name(node: ast.Raise) -> str | None:
    """Return the class name a raise statement raises, or None for a bare re-raise."""
    target = node.exc
    if isinstance(target, ast.Call):
        target = target.func
    if isinstance(target, ast.Name):
        return target.id
    if isinstance(target, ast.Attribute):
        return target.attr
    return None


def check_exceptions(path: str, tree: ast.AST, rc: dict) -> list[str]:
    """Report raised builtin exceptions and exception classes defined outside the errors module."""
    problems = []
    home = rc.get("exceptions_module")
    builtin_names = builtin_exception_names()
    for node in ast.walk(tree):
        if isinstance(node, ast.Raise) and raised_name(node) in builtin_names:
            problems.append(f"{path}:{node.lineno}: raise a class from {home}, not the builtin "
                            f"{raised_name(node)} [exceptions_module]")
        if isinstance(node, ast.ClassDef) and path != home and defines_exception(node, builtin_names):
            problems.append(f"{path}:{node.lineno}: exception class {node.name} belongs in {home} "
                            "[exceptions_module]")
    return problems


def defines_exception(node: ast.ClassDef, builtin_names: set[str]) -> bool:
    """Tell whether a class derives from a builtin exception or from a name ending in Error."""
    for base in node.bases:
        name = base.id if isinstance(base, ast.Name) else getattr(base, "attr", "")
        if name in builtin_names or name.endswith("Error"):
            return True
    return False


def check_except(path: str, tree: ast.AST) -> list[str]:
    """Report bare except clauses and except clauses that catch Exception or BaseException."""
    problems = []
    for node in ast.walk(tree):
        if not isinstance(node, ast.ExceptHandler):
            continue
        caught = [node.type] if node.type is not None and not isinstance(node.type, ast.Tuple) else (
            list(node.type.elts) if node.type is not None else [])
        names = {item.id for item in caught if isinstance(item, ast.Name)}
        if node.type is None or names & BROAD:
            problems.append(f"{path}:{node.lineno}: catch the specific error classes, not Exception "
                            "[no_broad_except]")
    return problems


def check_annotations(path: str, tree: ast.AST) -> list[str]:
    """Report functions with a parameter or a return value that has no annotation."""
    problems = []
    for node in ast.walk(tree):
        if not isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)):
            continue
        args = node.args.posonlyargs + node.args.args + node.args.kwonlyargs
        args += [a for a in (node.args.vararg, node.args.kwarg) if a is not None]
        for arg in args:
            if arg.annotation is None and arg.arg not in ("self", "cls"):
                problems.append(f"{path}:{node.lineno}: parameter {arg.arg} of {node.name} has no "
                                "annotation [require_annotations]")
        if node.returns is None:
            problems.append(f"{path}:{node.lineno}: {node.name} has no return annotation "
                            "[require_annotations]")
    return problems


def check_docstrings(path: str, tree: ast.Module) -> list[str]:
    """Report a missing module docstring and public functions or classes without a docstring."""
    problems = []
    if ast.get_docstring(tree) is None:
        problems.append(f"{path}:1: the module has no docstring [require_docstrings]")
    for node in ast.walk(tree):
        if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)):
            if not node.name.startswith("_") and ast.get_docstring(node) is None:
                problems.append(f"{path}:{node.lineno}: {node.name} has no docstring "
                                "[require_docstrings]")
    return problems


def check_imports(path: str, tree: ast.AST) -> list[str]:
    """Report imported names that the file never uses."""
    imported = {}
    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            for alias in node.names:
                imported[(alias.asname or alias.name).split(".")[0]] = node.lineno
        if isinstance(node, ast.ImportFrom) and node.module != "__future__":
            for alias in node.names:
                imported[alias.asname or alias.name] = node.lineno
    used = {n.id for n in ast.walk(tree) if isinstance(n, ast.Name)}
    used |= {n.value.id for n in ast.walk(tree) if isinstance(n, ast.Attribute) and isinstance(n.value, ast.Name)}
    return [f"{path}:{line}: {name} is imported but never used [no_unused_imports]"
            for name, line in imported.items() if name not in used]


def check_lines(path: str, text: str, limit: int) -> list[str]:
    """Report lines longer than the limit."""
    return [f"{path}:{i}: the line is {len(line)} characters, the limit is {limit} [max_line_length]"
            for i, line in enumerate(text.splitlines(), 1) if len(line) > limit]


def lint_source(path: str, text: str, rc: dict) -> list[str]:
    """Lint one file and return the problem lines, sorted by line number."""
    try:
        tree = ast.parse(text)
    except SyntaxError as error:
        return [f"{path}:{error.lineno}: syntax error: {error.msg}"]
    problems = []
    if rc.get("exceptions_module"):
        problems += check_exceptions(path, tree, rc)
    if rc.get("no_broad_except"):
        problems += check_except(path, tree)
    if rc.get("require_annotations"):
        problems += check_annotations(path, tree)
    if rc.get("require_docstrings"):
        problems += check_docstrings(path, tree)
    if rc.get("no_unused_imports") and not path.endswith("__init__.py"):
        problems += check_imports(path, tree)
    if rc.get("max_line_length"):
        problems += check_lines(path, text, rc["max_line_length"])
    return sorted(problems, key=lambda p: int(p.split(":")[1]))


def python_files(root: str, folders: list[str]) -> list[str]:
    """List the .py files under the folders, relative to the root, with forward slashes."""
    found = []
    for folder in folders:
        for base, _dirs, names in os.walk(os.path.join(root, folder)):
            for name in names:
                if name.endswith(".py"):
                    found.append(os.path.relpath(os.path.join(base, name), root).replace(os.sep, "/"))
    return sorted(found)


def lint_project(root: str, rc: dict) -> list[str]:
    """Lint every file under the configured folders."""
    problems = []
    for rel in python_files(root, rc["paths"]):
        with open(os.path.join(root, rel), encoding="utf-8") as handle:
            problems += lint_source(rel, handle.read(), rc)
    return problems


def main(argv: list[str]) -> int:
    """Run the linter. Options: --root <folder> and --config <file>. Return the exit code."""
    root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    config = os.path.join(root, "lint.json")
    if "--root" in argv:
        root = argv[argv.index("--root") + 1]
    if "--config" in argv:
        config = argv[argv.index("--config") + 1]
    with open(config, encoding="utf-8") as handle:
        rc = json.load(handle)
    problems = lint_project(root, rc)
    if not problems:
        print("lint ok")
        return 0
    print("\n".join(problems))
    print(f"{len(problems)} problem(s)")
    return 1


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
