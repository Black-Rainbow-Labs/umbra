import importlib
import json
import os
import sys

sys.path.insert(0, os.getcwd())
module = importlib.import_module("billing")
names = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "public.json")))
missing = [n for n in names if not hasattr(module, n)]
if missing:
    print("missing: " + ", ".join(missing))
    sys.exit(1)
print("all %d public names present" % len(names))
