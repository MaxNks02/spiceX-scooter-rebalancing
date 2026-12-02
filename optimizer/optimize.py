import benchmark


def plan(case, graph, method="sa", seed=0, on_progress=None):
    return benchmark.greedy(case)
