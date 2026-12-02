import time

from optimizer import construct, moves, optimize

POP = 20
ELITE = 2
TOURNAMENT = 3
EPS = 1e-9


def mutate(p, plan, rng, count):
    for k in range(count):
        move = moves.random_move(plan, rng)
        if move is not None and optimize.feasible(p, move[0]):
            plan = move[0]
    return plan


def repair(p, plan):
    left = p.need[:]
    out = []
    for v, route in enumerate(plan):
        load = 0
        new = []
        for s, q in route:
            if q > 0:
                q = min(q, left[s], p.cap[v] - load)
            else:
                q = -min(-q, -left[s], load)
            if q != 0:
                new.append((s, q))
                left[s] -= q
                load += q
        out.append(new)
    return construct.complete(p, out)


def crossover(p, a, b, rng):
    child = [(a if rng.random() < 0.5 else b)[v] for v in range(len(a))]
    return repair(p, child)


def tournament(pop, scores, rng):
    picks = [rng.randrange(len(pop)) for k in range(TOURNAMENT)]
    return pop[min(picks, key=lambda k: scores[k])]


def ga(p, start, rng, limit, iters=None, on_progress=None):
    if not any(start):
        return start
    pop = [start] + [mutate(p, start, rng, 5) for k in range(POP - 1)]
    scores = [optimize.cost(p, x)[0] for x in pop]
    best = start
    j_best = scores[0]
    clock = time.perf_counter()
    gen = 0
    while time.perf_counter() - clock < limit and (iters is None or gen < iters):
        gen += 1
        order = sorted(range(POP), key=lambda k: scores[k])
        nxt = [pop[k] for k in order[:ELITE]]
        while len(nxt) < POP:
            child = crossover(p, tournament(pop, scores, rng), tournament(pop, scores, rng), rng)
            nxt.append(mutate(p, child, rng, rng.randint(1, 3)))
        pop = nxt
        scores = [optimize.cost(p, x)[0] for x in pop]
        k = min(range(POP), key=lambda k: scores[k])
        if scores[k] < j_best - EPS and optimize.feasible(p, pop[k]):
            best, j_best = pop[k], scores[k]
            optimize.report(p, on_progress, gen, best)
    return best
