"""Works out the order in which the services start."""


def start_order(configs):
    """Returns the service names in start order, so that a service comes after the services it depends on.

    @param configs - {service name: effective config dict}
    """
    started = []
    pending = sorted(configs)
    while pending:
        for name in pending:
            if all(dep in started for dep in configs[name]["depends_on"]):
                started.append(name)
                pending.remove(name)
    return started
