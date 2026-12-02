def busy(plan):
    return [v for v, route in enumerate(plan) if route]


def pick(plan, rng):
    v = rng.choice(busy(plan))
    return v, rng.randrange(len(plan[v]))


def trips(route):
    out = []
    load = 0
    start = 0
    for k, (s, q) in enumerate(route):
        load += q
        if load == 0:
            out.append((start, k + 1))
            start = k + 1
    return out


def bounds(route):
    return [0] + [b for a, b in trips(route)]


def relocate(plan, rng):
    v, i = pick(plan, rng)
    w = rng.randrange(len(plan))
    new = plan[:]
    a = plan[v][:]
    stop = a.pop(i)
    b = a if w == v else plan[w][:]
    b.insert(rng.randint(0, len(b)), stop)
    new[v] = a
    new[w] = b
    return new, {v, w}


def swap(plan, rng):
    v, i = pick(plan, rng)
    w, j = pick(plan, rng)
    if (v, i) == (w, j):
        return None
    new = plan[:]
    new[v] = plan[v][:]
    new[w] = new[v] if w == v else plan[w][:]
    new[v][i], new[w][j] = plan[w][j], plan[v][i]
    return new, {v, w}


def two_opt(plan, rng):
    v, i = pick(plan, rng)
    j = rng.randrange(len(plan[v]))
    if i == j:
        return None
    i, j = min(i, j), max(i, j)
    route = plan[v]
    new = plan[:]
    new[v] = route[:i] + route[i:j + 1][::-1] + route[j + 1:]
    return new, {v}


def move_trip(plan, rng):
    v = rng.choice(busy(plan))
    a, b = rng.choice(trips(plan[v]))
    block = plan[v][a:b]
    rest = plan[v][:a] + plan[v][b:]
    w = rng.randrange(len(plan))
    target = rest if w == v else plan[w]
    k = rng.choice(bounds(target))
    new = plan[:]
    new[v] = rest
    new[w] = target[:k] + block + target[k:]
    return new, {v, w}


def split(plan, rng):
    v, i = pick(plan, rng)
    s, q = plan[v][i]
    if abs(q) < 2:
        return None
    sign = 1 if q > 0 else -1
    part = rng.randint(1, abs(q) - 1)
    w = rng.randrange(len(plan))
    new = plan[:]
    new[v] = plan[v][:]
    new[w] = new[v] if w == v else plan[w][:]
    new[v][i] = (s, sign * part)
    new[w].insert(rng.randint(0, len(new[w])), (s, sign * (abs(q) - part)))
    return new, {v, w}


def merge(plan, rng):
    v, i = pick(plan, rng)
    s, q = plan[v][i]
    others = [(w, j) for w, route in enumerate(plan) for j, stop in enumerate(route)
              if stop[0] == s and (w, j) != (v, i)]
    if not others:
        return None
    w, j = rng.choice(others)
    new = plan[:]
    new[v] = plan[v][:]
    new[w] = new[v] if w == v else plan[w][:]
    new[v][i] = (s, q + plan[w][j][1])
    del new[w][j]
    return new, {v, w}


MOVES = [relocate, swap, two_opt, move_trip, split, merge]


def random_move(plan, rng):
    return rng.choice(MOVES)(plan, rng)
