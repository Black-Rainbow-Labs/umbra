"""Works out the order in which the services start."""


def start_order(configs):
    """Returns the service names in start order, so that a service comes after the services it depends on.

    Services start in rounds: a round holds every service whose dependencies started in earlier rounds, sorted by name.

    @param configs - {service name: effective config dict}
    """
    started = []
    pending = set(configs)
    while pending:
        ready = sorted(name for name in pending if all(dep in started for dep in configs[name]["depends_on"]))
        if not ready:
            raise ValueError("dependency cycle among: " + ", ".join(sorted(pending)))
        started += ready
        pending -= set(ready)
    return started
