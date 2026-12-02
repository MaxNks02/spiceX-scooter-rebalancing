def route_sheet(case, result):
    edges = {e["id"]: e for e in case["edges"]}
    start = {t["id"]: t["start_node_id"] for t in case["trucks"]}
    lines = [f"CASE {case['id']}   period: {case['period']}   deadline: {case['deadline_minutes']} min"]
    for event in case["events"]:
        lines.append(f"  road closed at {event['at_minute']:g} min: {', '.join(event['edge_ids'])}")

    lines.append("")
    lines.append("ALLOCATION PLAN  (+ pick up, - drop)")
    for route in result["routes"]:
        parts = []
        for v in route["visits"]:
            if v["drop"]:
                parts.append(f"{v['station_id']} -{v['drop']}")
            if v["pickup"]:
                parts.append(f"{v['station_id']} +{v['pickup']}")
        lines.append(f"  {route['truck_id']}: " + (", ".join(parts) if parts else "not used"))

    for route in result["routes"]:
        if not route["visits"]:
            continue
        tid = route["truck_id"]
        lines.append("")
        lines.append(f"ROUTE SHEET  {tid}  (starts at {start[tid]})")
        lines.append(f"  {'#':>2}  {'arrive':>6}  {'zone':<6} {'action':<16} {'load':>4}  path (minutes, km)")
        done = 0
        for i, v in enumerate(route["visits"], 1):
            leg = route["traversals"][done:v["edges_traversed"]]
            done = v["edges_traversed"]
            if leg:
                nodes = [edges[leg[0]["edge_id"]]["from"]] + [edges[t["edge_id"]]["to"] for t in leg]
                minutes = leg[-1]["arrive_minute"] - leg[0]["depart_minute"]
                km = sum(edges[t["edge_id"]]["distance_km"] for t in leg)
                path = " > ".join(nodes) + f"  ({minutes:.1f} min, {km:.2f} km)"
            else:
                path = "already there"
            action = []
            if v["drop"]:
                action.append(f"drop {v['drop']}")
            if v["pickup"]:
                action.append(f"pick up {v['pickup']}")
            lines.append(f"  {i:>2}  {v['at_minute']:>6.1f}  {v['station_id']:<6} {', '.join(action):<16} "
                         f"{v['load_after']:>4}  {path}")
        lines.append(f"  finished at {route['minutes']:.1f} min, {route['distance_km']:.2f} km")
        for r in route["reroutes"]:
            lines.append(f"  re-routed at {r['at_minute']:.1f} min at {r['node_id']} "
                         f"(closed: {', '.join(r['closed_edge_ids'])})")

    lines.append("")
    lines.append(f"METRIC 1  makespan (last van finishes): {result['makespan_minutes']:.1f} min")
    lines.append(f"METRIC 2  total distance of all vans:  {result['distance_km']:.2f} km")
    lines.append(f"complete: {result['complete']}   unmet target: {result['unmet_target']}")
    return "\n".join(lines)
