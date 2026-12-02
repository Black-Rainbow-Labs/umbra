"""The endpoints. Add a module here and list it in MODULES to register it."""

from . import comments, comments_create, health, items, items_create, metrics, projects, projects_create, search, tags, tags_create

MODULES = [health, metrics, items, items_create, tags, tags_create, comments, comments_create, projects, projects_create, search]
ROUTES = {module.PATH: module.handle for module in MODULES}
PUBLIC = {module.PATH for module in MODULES if getattr(module, "PUBLIC", False)}
