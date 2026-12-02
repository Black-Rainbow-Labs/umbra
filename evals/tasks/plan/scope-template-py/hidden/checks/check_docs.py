import ast
import json
import os
import sys

SKIP = {"tests", "test", "_hidden", "__pycache__", "node_modules", ".git", "_agent_output"}


def collect(root):
    docs = {}
    for folder, dirs, files in os.walk(root):
        dirs[:] = [d for d in dirs if d not in SKIP]
        for name in files:
            if not name.endswith(".py") or name.startswith("test_"):
                continue
            with open(os.path.join(folder, name), encoding="utf8") as handle:
                tree = ast.parse(handle.read())
            for node in ast.walk(tree):
                if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)):
                    doc = ast.get_docstring(node)
                    if doc:
                        docs.setdefault(node.name, set()).add(doc)
    return docs


if len(sys.argv) > 1 and sys.argv[1] == "--dump":
    print(json.dumps({k: sorted(v) for k, v in sorted(collect(sys.argv[2]).items())}, indent=1))
    sys.exit(0)

here = os.path.dirname(os.path.abspath(__file__))
expected = json.load(open(os.path.join(here, "docs.json"), encoding="utf8"))
found = collect(os.getcwd())
missing = [name for name, docs in expected.items() if not set(docs) <= found.get(name, set())]
if missing:
    print("docstring missing or changed: " + ", ".join(missing[:8]))
    sys.exit(1)
print("all %d docstrings kept" % len(expected))
