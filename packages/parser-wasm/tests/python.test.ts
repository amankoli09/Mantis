import { describe, expect, it } from 'vitest';
import { parseSource } from '../src/index.js';

describe('parser-wasm Python', () => {
  it('finds decorators, definitions, calls and exact positions', async () => {
    const parsed = await parseSource('python', 'app.py', '@app.get("/pets")\ndef pets():\n    return request.args.get("limit")\n');
    expect(parsed.errors).toEqual([]);
    expect(parsed.decorators().map((node) => node.text)).toEqual(['@app.get("/pets")']);
    expect(parsed.functions().map((node) => [node.text.split('(')[0], node.line, node.column])).toEqual([['def pets', 2, 1]]);
    expect(parsed.calls().map((call) => call.receiver)).toContain('request.args');
  });

  it.each(Array.from({ length: 15 }, (_, n) => [`value_${n} = ${n}\n`]))('parses a Python snippet %#', async (source) => {
    expect((await parseSource('python', 'snippet.py', source)).errors).toEqual([]);
  });
});
