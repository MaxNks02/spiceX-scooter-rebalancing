import time

from optimizer import moves, optimize

CANDIDATES = 20
TRIES = 5
TENURE_MIN = 5
TENURE_MAX = 10
STALL = 300
EPS = 1e-9


def arcs(p, plan, vans):
    out = set()
    for v in vans:
        at = p.start[v]
        for s, q in plan[v]:
            out.add((at, s))
            at = s
    return out


def neighbours(p, plan, rng):
    out = []
    for k in range(CANDIDATES * TRIES):
        move = moves.random_move(plan, rng)
        if move is not None and optimize.feasible(p, move[0]):
            out.append(move)
            if len(out) == CANDIDATES:
                break
    return out


def score(p, cur, cand, vans):
    kms = cur[2][:]
    mins = cur[3][:]
    for v in vans:
        kms[v], mins[v] = optimize.route_cost(p, v, cand[v])
    return optimize.total(kms, mins), cand, kms, mins


def choose(p, cur, best, until, it, rng):
    chosen = None
    for cand, vans in neighbours(p, cur[1], rng):
        old = arcs(p, cur[1], vans)
        new = arcs(p, cand, vans)
        state = score(p, cur, cand, vans)
        blocked = any(until.get(a, 0) >= it for a in old - new)
        if blocked and state[0] >= best[0] - EPS:
            continue
        if chosen is None or state[0] < chosen[0][0]:
            chosen = (state, new - old)
    return chosen


def tabu(p, start, rng, limit, iters=None, on_progress=None):
    if not any(start):
        return start
    pairs = [optimize.route_cost(p, v, route) for v, route in enumerate(start)]
    kms = [km for km, minutes in pairs]
    mins = [minutes for km, minutes in pairs]
    cur = best = (optimize.total(kms, mins), start, kms, mins)
    until = {}
    stall = 0
    clock = time.perf_counter()
    it = 0
    while time.perf_counter() - clock < limit and (iters is None or it < iters):
        it += 1
        chosen = choose(p, cur, best, until, it, rng)
        if chosen is None:
            continue
        cur, added = chosen
        tenure = rng.randint(TENURE_MIN, TENURE_MAX)
        for a in added:
            until[a] = it + tenure
        stall += 1
        if cur[0] < best[0] - EPS:
            best = cur
            stall = 0
            optimize.report(p, on_progress, it, cur[1])
        elif stall >= STALL:
            cur = best
            until = {}
            stall = 0
    return best[1]
