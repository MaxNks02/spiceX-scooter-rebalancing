import math
import statistics
import time

from optimizer import moves, optimize

SPEED = 30000
FLOOR = 0.001
ACCEPT = 0.4
SAMPLES = 100
EPS = 1e-9


def start_temp(p, plan, rng):
    j = optimize.cost(p, plan)[0]
    worse = []
    for k in range(SAMPLES):
        move = moves.random_move(plan, rng)
        if move is None or not optimize.feasible(p, move[0]):
            continue
        delta = optimize.cost(p, move[0])[0] - j
        if delta > EPS:
            worse.append(delta)
    if not worse:
        return 0.05 * j
    return statistics.median(worse) / -math.log(ACCEPT)


def search(p, start, method, rng, limit, iters=None, on_progress=None):
    if not any(start):
        return start
    pairs = [optimize.route_cost(p, v, route) for v, route in enumerate(start)]
    kms = [km for km, minutes in pairs]
    mins = [minutes for km, minutes in pairs]
    cur = best = (optimize.total(kms, mins), start, kms, mins)
    t0 = temp = start_temp(p, start, rng) if method == "sa" else 0.0
    steps = SPEED * limit if iters is None else min(iters, SPEED * limit)
    cool = FLOOR ** (1 / max(1, steps))
    clock = time.perf_counter()
    it = 0
    while time.perf_counter() - clock < limit and (iters is None or it < iters):
        it += 1
        move = moves.random_move(cur[1], rng)
        if move is None or not optimize.feasible(p, move[0]):
            continue
        cand, vans = move
        kms = cur[2][:]
        mins = cur[3][:]
        for v in vans:
            kms[v], mins[v] = optimize.route_cost(p, v, cand[v])
        j = optimize.total(kms, mins)
        delta = j - cur[0]
        if delta < EPS or (temp > 0 and rng.random() < math.exp(-delta / temp)):
            cur = (j, cand, kms, mins)
            if j < best[0] - EPS:
                best = cur
                optimize.report(p, on_progress, it, cand)
        temp *= cool
        if temp > 0 and temp < t0 * FLOOR:
            temp = t0
            cur = best
    return best[1]
