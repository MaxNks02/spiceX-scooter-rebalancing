from optimizer import optimize


def construct(p):
    return complete(p, [[] for v in p.tids])


def complete(p, plan):
    left = p.need[:]
    pos = []
    time = []
    loads = []
    for v, route in enumerate(plan):
        for s, q in route:
            left[s] -= q
        pos.append(route[-1][0] if route else p.start[v])
        time.append(optimize.route_cost(p, v, route)[1])
        loads.append(sum(q for s, q in route))
    for v in range(len(plan)):
        deliver(p, plan, v, pos, time, left, loads[v])
    while any(x < 0 for x in left):
        v = time.index(min(time))
        load = collect(p, plan, v, pos, time, left)
        if load == 0:
            break
        deliver(p, plan, v, pos, time, left, load)
    return plan


def nearest(p, at, cands):
    return min(cands, key=lambda s: (p.mins[at][s], p.km[at][s], s))


def go(p, plan, v, pos, time, s, q):
    plan[v].append((s, q))
    time[v] += p.mins[pos[v]][s]
    pos[v] = s


def collect(p, plan, v, pos, time, left):
    load = 0
    deficit = -sum(x for x in left if x < 0)
    while load < p.cap[v]:
        cands = [s for s, x in enumerate(left) if x > 0]
        if not cands:
            break
        s = nearest(p, pos[v], cands)
        q = min(p.cap[v] - load, left[s], deficit - load)
        if q <= 0:
            break
        go(p, plan, v, pos, time, s, q)
        left[s] -= q
        load += q
    return load


def deliver(p, plan, v, pos, time, left, load):
    while load > 0:
        s = nearest(p, pos[v], [s for s, x in enumerate(left) if x < 0])
        q = min(load, -left[s])
        go(p, plan, v, pos, time, s, -q)
        left[s] += q
        load -= q
