type Call = { caller: string; callee: string };
type Effects = { direct?: readonly string[]; observed?: readonly string[] | null };

type Component<E> = {
  index: number;
  members: string[];
  inside: E[];
  ins: Map<Component<E>, E[]>;
  outs: Map<Component<E>, E[]>;
};

// The compiled factory also runs in the offline report. Keep runtime dependencies
// inside it and pass report data as values, never as fragments of script source.
export function createGraphKernel<E extends Call>(
  symbols: ReadonlyMap<string, Effects>,
  edges: readonly E[],
  byCaller: ReadonlyMap<string, readonly E[]>,
) {
  const callers = new Map<string, E[]>();
  for (const edge of edges) {
    const sites = callers.get(edge.callee) ?? [];
    sites.push(edge);
    callers.set(edge.callee, sites);
  }

  const direct = (f: Effects) => f.direct ?? [];
  const indirect = (f: Effects) => (f.observed ?? []).filter((k) => k !== '?' && !direct(f).includes(k));
  const observes = (key: string, kind: string) => symbols.get(key)?.observed?.includes(kind);

  // Iterative Kosaraju. Record finish order, not discovery order: siblings can
  // reach each other. Skip isolated declarations just like the call picker.
  function finishOrder() {
    const order: string[] = [];
    const seen = new Set<string>();
    for (const key of symbols.keys()) {
      if (seen.has(key) || !(byCaller.has(key) || callers.has(key))) continue;
      const stack = [{ key, next: 0 }];
      seen.add(key);
      while (stack.length) {
        const frame = stack[stack.length - 1]!;
        const edge = byCaller.get(frame.key)?.[frame.next++];
        if (!edge) {
          order.push(frame.key);
          stack.pop();
        } else if (!seen.has(edge.callee)) {
          seen.add(edge.callee);
          stack.push({ key: edge.callee, next: 0 });
        }
      }
    }
    return order.reverse();
  }

  function condense() {
    const group = new Map<string, Component<E>>();
    const all: Component<E>[] = [];
    for (const key of finishOrder()) {
      if (group.has(key)) continue;
      const c: Component<E> = {
        index: all.length + 1,
        members: [key],
        inside: [],
        ins: new Map(),
        outs: new Map(),
      };
      group.set(key, c);
      all.push(c);
      for (const member of c.members) {
        for (const { caller } of callers.get(member) ?? []) {
          if (group.has(caller)) continue;
          group.set(caller, c);
          c.members.push(caller);
        }
      }
    }
    // Both ends share one list, preserving repeated call sites in report order.
    for (const edge of edges) {
      const a = group.get(edge.caller),
        b = group.get(edge.callee);
      if (!a || !b) continue;
      if (a === b) a.inside.push(edge);
      else {
        const sites = a.outs.get(b) ?? [];
        sites.push(edge);
        a.outs.set(b, sites);
        b.ins.set(a, sites);
      }
    }
    all.sort((a, b) => b.members.length - a.members.length || b.inside.length - a.inside.length);
    return { group, all };
  }
  let cached: ReturnType<typeof condense> | undefined;
  const components = () => (cached ??= condense());

  // Reconstruct only the selected witness, not a copy for every queue entry.
  function trace(via: Map<string, E>, key: string, previous: keyof Call) {
    const path: E[] = [];
    for (let edge = via.get(key); edge; edge = via.get(edge[previous])) path.push(edge);
    return path;
  }

  function shortest(start: string, goal: (key: string) => boolean, allowed: (key: string) => boolean = () => true) {
    const queue = [start],
      via = new Map<string, E>();
    for (const key of queue) {
      for (const edge of byCaller.get(key) ?? []) {
        const next = edge.callee;
        if (!allowed(next)) continue;
        // Match before deduplication so even a one-edge self-call counts.
        if (goal(next)) return [...trace(via, key, 'caller').reverse(), edge];
        if (next === start || via.has(next)) continue;
        via.set(next, edge);
        queue.push(next);
      }
    }
    return null;
  }

  function returnPath(start: string) {
    return shortest(start, (key) => key === start) ?? [];
  }

  function effectPath(start: string, kind: string) {
    const source = (key: string) => symbols.get(key)?.direct?.includes(kind) === true;
    if (!symbols.has(start)) return null;
    if (source(start)) return []; // A direct effect is a valid zero-hop witness.
    return shortest(start, source, (key) => observes(key, kind) === true);
  }

  function upstream(start: string, kind: string) {
    const queue = [start],
      depth = new Map([[start, 0]]),
      via = new Map<string, E>();
    for (const key of queue) {
      for (const edge of callers.get(key) ?? []) {
        if (depth.has(edge.caller) || !observes(edge.caller, kind)) continue;
        via.set(edge.caller, edge);
        depth.set(edge.caller, depth.get(key)! + 1);
        queue.push(edge.caller);
      }
    }
    return { keys: queue.slice(1), depth, pathToSource: (key: string) => trace(via, key, 'callee') };
  }

  return { callers, direct, indirect, components, returnPath, effectPath, upstream };
}
