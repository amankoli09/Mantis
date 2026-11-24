import { createRequire } from 'node:module';
import { Worker } from 'node:worker_threads';
import type { File } from '@babel/types';

const workerProgram = `
  const { parentPort, workerData } = require('node:worker_threads');
  try {
    const { parse } = require(workerData.parserPath);
    const ast = parse(workerData.source, { sourceType: 'unambiguous', plugins: ['typescript', 'jsx'] });
    const stack = [ast]; let count = 0;
    while (stack.length) {
      const node = stack.pop();
      if (!node || typeof node !== 'object') continue;
      if (Array.isArray(node)) { for (let i = node.length - 1; i >= 0; i--) stack.push(node[i]); continue; }
      if (typeof node.type !== 'string') continue;
      if (++count > workerData.maxNodes) {
        const error = new Error('AST node budget exceeded'); error.name = 'ParserBudgetError'; error.loc = node.loc?.start; throw error;
      }
      for (const [key, value] of Object.entries(node)) if (key !== 'loc' && key !== 'tokens' && key !== 'comments' && value && typeof value === 'object') stack.push(value);
    }
    parentPort.postMessage({ ok: true, ast });
  } catch (error) {
    parentPort.postMessage({ ok: false, message: String(error.message), name: error.name, line: error.loc?.line, column: error.loc?.column });
  }
`;

type ParserResult = {ok:true;ast:File} | {ok:false;message:string;name?:string;line?:number;column?:number};
export class ParserTimeoutError extends Error {
  constructor(timeoutMs: number) { super(`Parser exceeded the ${timeoutMs} ms per-file limit`); this.name = 'ParserTimeoutError'; }
}

/** Parse source in a disposable worker; source text is data, never executed as code. */
export function parseBounded(source: string, options: {timeoutMs?:number;maxNodes?:number;createWorker?:(source:string)=>Worker} = {}): Promise<File> {
  const timeoutMs = options.timeoutMs ?? 10_000;
  return new Promise((resolve, reject) => {
    const createWorker = options.createWorker ?? ((text: string) => {
      const localRequire = createRequire(typeof __filename === 'string' ? __filename : import.meta.url);
      return new Worker(workerProgram, {eval:true,workerData:{parserPath:localRequire.resolve('@babel/parser'),source:text,maxNodes:options.maxNodes ?? 100_000}});
    });
    const worker = createWorker(source);
    let settled = false;
    const finish = () => { settled = true; clearTimeout(timer); };
    const timer = setTimeout(() => {
      if (settled) return;
      finish();
      void worker.terminate();
      reject(new ParserTimeoutError(timeoutMs));
    },timeoutMs);
    worker.once('message', (result: ParserResult) => {
      if (settled) return;
      finish();
      if (result.ok) resolve(result.ast);
      else {
        const error = new Error(result.message) as Error & {loc?: {line:number;column:number}};
        if (result.name) error.name = result.name;
        if (result.line !== undefined) error.loc = {line:result.line,column:result.column ?? 0};
        reject(error);
      }
    });
    worker.once('error', error => { if (!settled) { finish(); reject(error); } });
    worker.once('exit', code => { if (!settled) { finish(); reject(new Error(`Parser worker exited before returning a result (${code})`)); } });
  });
}
