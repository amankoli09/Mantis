import { describe, expect, it } from 'vitest';
import { parsePythonFile } from '../src/python-parser.js';
import { DependencyResolver } from '../src/dependencies.js';

describe('FastAPI dependency resolver', () => {
  it('extracts query parameters contributed by function dependencies', () => {
    const code = `def pagination_params(page: int = 1, limit: int = 20):
    return {"page": page, "limit": limit}

def search_params(q: str, pagination = Depends(pagination_params)):
    return {"q": q, "pagination": pagination}
`;
    const parsed = parsePythonFile('deps.py', code);
    const resolver = new DependencyResolver();
    resolver.registerFile(parsed);

    const result = resolver.resolveDependencies(['search_params'], 'deps.py');
    expect(result.allDeps).toEqual(['search_params', 'pagination_params']);
    expect(result.params.map((p) => p.name)).toEqual(['q', 'page', 'limit']);
    expect(result.hasCycle).toBe(false);
  });

  it('extracts parameters from class dependency __init__', () => {
    const code = `class CommonFilter:
    def __init__(self, filter_text: str = "", active_only: bool = True):
        self.filter_text = filter_text
        self.active_only = active_only
`;
    const parsed = parsePythonFile('class_deps.py', code);
    const resolver = new DependencyResolver();
    resolver.registerFile(parsed);

    const result = resolver.resolveDependencies(['CommonFilter'], 'class_deps.py');
    expect(result.params.map((p) => p.name)).toEqual(['filter_text', 'active_only']);
  });

  it('detects cyclic dependencies without infinite recursion', () => {
    const code = `def dep_a(b = Depends(dep_b)): pass
def dep_b(a = Depends(dep_a)): pass
`;
    const parsed = parsePythonFile('cyclic.py', code);
    const resolver = new DependencyResolver();
    resolver.registerFile(parsed);

    const result = resolver.resolveDependencies(['dep_a'], 'cyclic.py');
    expect(result.hasCycle).toBe(true);
    expect(result.allDeps).toContain('dep_a');
    expect(result.allDeps).toContain('dep_b');
  });
});
