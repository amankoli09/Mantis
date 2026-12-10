/* eslint-disable @typescript-eslint/no-explicit-any, no-empty */
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { parse } from '@babel/parser';
import type { File } from '@babel/types';
import { CONFIG_FILE_BYTES, createDiagnostic, generateEndpointId, readBoundedFile, sortEndpoints, validateModel, type ApiModel, type Diagnostic, type Endpoint, type HttpMethod } from '@mantis/core';

const METHODS: HttpMethod[] = ['GET', 'HEAD', 'POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS'];
const EXT = /\.(js|jsx|ts|tsx)$/;
type Rec = { file: string; ast: File; source: string };
const pos = (n: any, file: string, kind: any = 'literal') => ({ kind, filePath: file, line: n?.loc?.start.line ?? 1, column: n?.loc?.start.column ?? 0 });
const nme = (n: any) => n?.type === 'Identifier' ? n.name : n?.type === 'StringLiteral' ? n.value : undefined;
const val = (n: any) => n?.type === 'StringLiteral' ? n.value : undefined;
const callee = (n: any) => n?.callee?.type === 'Identifier' ? n.callee.name : n?.callee?.type === 'MemberExpression' ? nme(n.callee.property) : undefined;
function each(n: any, f: (x: any) => void): void { if (!n || typeof n !== 'object') return; f(n); for (const [k, v] of Object.entries(n)) { if (k === 'loc' || k === 'start' || k === 'end' || k === 'errors') continue; if (Array.isArray(v)) { for (const x of v) if (x && typeof x === 'object' && 'type' in x) each(x, f); } else if (v && typeof v === 'object' && 'type' in v) each(v, f); } }
async function load(root: string, diagnostics: Diagnostic[]): Promise<Rec[]> {
  const files: string[] = [];
  async function visit(dir: string): Promise<void> { let entries: import('node:fs').Dirent[]; try { entries = await fs.readdir(dir, { withFileTypes: true }); } catch { return; } for (const e of entries.sort((a,b) => a.name.localeCompare(b.name))) { if (['node_modules','.git','.next','dist','build','coverage'].includes(e.name)) continue; const p = path.join(dir,e.name); if (e.isDirectory()) await visit(p); else if (e.isFile() && EXT.test(e.name)) files.push(p); } }
  await visit(root); const out: Rec[] = [];
  for (const full of files.sort()) { const file = path.relative(root, full).split(path.sep).join('/'); try { const source = await readBoundedFile(full, 'source', CONFIG_FILE_BYTES); const ast = parse(source, { sourceType: 'unambiguous', plugins: ['typescript','jsx'], errorRecovery: true }); for (const e of ast.errors ?? []) diagnostics.push(createDiagnostic('MT-P001', { file, reason: e.message }, { file, line: e.loc?.line ?? 1, column: e.loc?.column ?? 0 })); out.push({file,source,ast}); } catch (e) { const x=e as any; diagnostics.push(createDiagnostic('MT-P001', { file, reason: x.message ?? String(e) }, { file, line:x.loc?.line ??1,column:x.loc?.column??0 })); } }
  return out;
}
function filePath(file: string, app: boolean): { path?: string; unsupported?: string } {
  const prefix = app ? (file.startsWith('src/app/') ? 'src/app/' : 'app/') : (file.startsWith('src/pages/api/') ? 'src/pages/api/' : 'pages/api/');
  const parts = file.slice(prefix.length).split('/'); const base = parts.pop()!.replace(EXT,'');
  if (app && base !== 'route') return {}; if (!app && base !== 'index') parts.push(base);
  const clean: string[] = [];
  for (const p of parts) { if (p.startsWith('@') || /^\(\.{1,3}\)/.test(p)) return {unsupported:p}; if (p.startsWith('_')) return {}; if (/^\(.+\)$/.test(p)) continue; if (/^\[\[\.\.\.[^\]]+\]\]$/.test(p)) clean.push(':'+p.slice(5,-2)+'*?'); else if (/^\[\.\.\.[^\]]+\]$/.test(p)) clean.push(':'+p.slice(4,-1)+'*'); else if (/^\[[^\]]+\]$/.test(p)) clean.push(':'+p.slice(1,-1)); else clean.push(p); }
  return {path:(app ? '/' : '/api/')+clean.join('/').replace(/\/$/,'') || '/'};
}
function appMethods(r: Rec, records: readonly Rec[]): Array<{ method: HttpMethod; node: any; wrapper?: string; handler?: Rec }> {
  const out: Array<{method:HttpMethod;node:any;wrapper?:string;handler?:Rec}> = [];
  for (const s of r.ast.program.body as any[]) { if (s.type !== 'ExportNamedDeclaration') continue; const d=s.declaration; if (d?.type === 'FunctionDeclaration' && d.id && METHODS.includes(d.id.name)) out.push({method:d.id.name,node:s}); if (d?.type === 'VariableDeclaration') for (const x of d.declarations) if (x.id.type === 'Identifier' && METHODS.includes(x.id.name) && x.init) out.push({method:x.id.name,node:s,wrapper:x.init.type === 'CallExpression' ? callee(x.init) : undefined}); if (s.source?.value && typeof s.source.value === 'string') { const base=path.posix.normalize(path.posix.join(path.posix.dirname(r.file),s.source.value)); const handler=records.find(x=>x.file.replace(EXT,'')===base); for(const x of s.specifiers ?? []) { const m=nme(x.exported); if (m && METHODS.includes(m)) { const local=nme(x.local) ?? m; const declaration:any=handler?.ast.program.body.find((y:any)=>y.type==='ExportNamedDeclaration' && ((y.declaration?.id?.name===local)||y.declaration?.declarations?.some((d:any)=>d.id?.name===local))); const variable=declaration?.declaration?.declarations?.find((d:any)=>d.id?.name===local); out.push({method:m,node:s,handler,wrapper:variable?.init?.type==='CallExpression'?callee(variable.init):undefined}); } } } else for (const x of s.specifiers ?? []) { const m=nme(x.exported); if (m && METHODS.includes(m)) out.push({method:m,node:s}); } }
  return out;
}
function pageMethods(r: Rec): { methods: HttpMethod[]; uncertain: boolean; node: any } {
  const got = new Set<HttpMethod>(); let def: any;
  each(r.ast, x => {
    if (x.type === 'ExportDefaultDeclaration') def=x;
    if (x.type === 'BinaryExpression' && x.operator === '===') { const a=x.left?.type === 'StringLiteral' ? x.left : x.right?.type === 'StringLiteral' ? x.right : undefined; const b=a === x.left ? x.right : x.left; if (a && b?.type === 'MemberExpression' && nme(b.property) === 'method' && METHODS.includes(a.value)) got.add(a.value); }
    if (x.type === 'SwitchCase' && val(x.test) && METHODS.includes(val(x.test))) got.add(val(x.test));
    if (x.type === 'ObjectExpression') for (const property of x.properties ?? []) { const key=nme(property.key); if (key && METHODS.includes(key)) got.add(key); }
  });
  return {methods:got.size ? [...got] : def ? METHODS : [],uncertain:!!def && !got.size,node:def ?? r.ast.program};
}
function pagesBodyParserDisabled(r: Rec): boolean { let disabled=false; each(r.ast, x=>{if(x.type==='ObjectProperty'&&nme(x.key)==='bodyParser'&&x.value?.type==='BooleanLiteral'&&x.value.value===false) disabled=true;}); return disabled; }
function evidence(r: Rec, node: any = r.ast): Pick<Endpoint,'auth'|'effect'|'params'> & Partial<Pick<Endpoint,'effectEvidence'|'requestBody'>> {
  let auth: Endpoint['auth'] = {type:'none',details:'no auth evidence found. A proxy or gateway may still protect it.'}; let effect: Endpoint['effect']='unknown'; let effectEvidence: Endpoint['effectEvidence']; const params = new Map<string, any>(); let body=false;
  each(node, x => { if (x.type === 'CallExpression') { const c=callee(x); if (['getServerSession','getToken','auth','currentUser','withAuth','authenticated','clerkMiddleware','authMiddleware','updateSession','getUser'].includes(c ?? '')) auth={type:c==='getToken'?'bearer':'cookie',details:'auth evidence: '+c,evidence:{filePath:r.file,line:x.loc?.start.line??1,signal:c!}}; if (['delete','deleteMany','destroy','truncate','unlink','rm'].includes(c ?? '')) {effect='destructive';effectEvidence={filePath:r.file,line:x.loc?.start.line??1,signal:c!};} else if (['create','update','upsert','insert','save','writeFile','appendFile','post','put','patch'].includes(c ?? '') && effect !== 'destructive') {effect='write';effectEvidence={filePath:r.file,line:x.loc?.start.line??1,signal:c!};} else if (['find','findMany','findOne','select','query','get','count','aggregate'].includes(c ?? '') && effect === 'unknown') {effect='read';effectEvidence={filePath:r.file,line:x.loc?.start.line??1,signal:c!};} const o=x.callee?.object; if (['json','formData','text'].includes(c ?? '') && o?.type === 'Identifier') body=true; if (c === 'get' && o?.type === 'MemberExpression') { const key=val(x.arguments?.[0]), parent=nme(o.property); if (key && parent === 'searchParams') params.set('q'+key,{name:key,in:'query',required:false,provenance:pos(x,r.file,'inferred')}); if (key && ['headers','cookies'].includes(parent ?? '')) params.set('h'+key,{name:key,in:'header',required:false,provenance:pos(x,r.file,'inferred')}); } } if (x.type === 'MemberExpression' && x.object?.type === 'Identifier') { const p=nme(x.property); if (p === 'body') body=true; if (['query','headers','cookies'].includes(p ?? '')) params.set(p,{name:'*',in:p==='query'?'query':'header',required:false,provenance:pos(x,r.file,'inferred')}); } });
  return {auth,effect,...(effectEvidence?{effectEvidence}:{}),params:[...params.values()],...(body?{requestBody:{contentType:'application/json',required:false,provenance:pos(r.ast.program,r.file,'inferred')}}:{})};
}
async function config(root: string): Promise<{base:string;dynamic:boolean}> { for (const f of ['next.config.js','next.config.mjs','next.config.ts']) try { const source=await readBoundedFile(path.join(root,f),'next config',CONFIG_FILE_BYTES); const ast=parse(source,{sourceType:'unambiguous',plugins:['typescript']}); let o:any; each(ast,x=>{if(!o&&x.type==='ObjectExpression')o=x;}); const p=(k:string)=>o?.properties?.find((x:any)=>x.type==='ObjectProperty'&&nme(x.key)===k)?.value; return {base:val(p('basePath')) ?? '',dynamic:!!(p('rewrites')||p('redirects')||p('headers'))}; } catch {} return {base:'',dynamic:false}; }
function mw(r: Rec): { matcher?:string[]; auth?:Endpoint['auth']; uncertain:boolean } | undefined { if (!/^(src\/)?(middleware|proxy)\.[jt]s$/.test(r.file)) return; const matcher:string[]=[];let uncertain=false; each(r.ast,x=>{if(x.type==='VariableDeclarator'&&x.id?.name==='config'){const m=x.init?.properties?.find((p:any)=>nme(p.key)==='matcher')?.value;if(m?.type==='StringLiteral')matcher.push(m.value);else if(m?.type==='ArrayExpression')for(const y of m.elements){if(val(y))matcher.push(val(y));else uncertain=true;}else if(m)uncertain=true;}});return {matcher:matcher.length?matcher:undefined,auth:evidence(r).auth,uncertain}; }
function covered(pattern:string,u:string):boolean { if (pattern.includes('((?!')) { const x=pattern.match(/\(\?!([^)]*)\)/)?.[1] ?? ''; return !x.split('|').some(z=>z&&u.slice(1).startsWith(z.replace(/\\/g,''))); } return new RegExp('^'+pattern.replace(/:[A-Za-z0-9_]+\*/g,'.*').replace(/:[A-Za-z0-9_]+/g,'[^/]+')+'/?$').test(u); }
export async function scanNextjsProject(projectRoot:string):Promise<ApiModel> {
  const root=path.resolve(projectRoot),diagnostics:Diagnostic[]=[];const rs=await load(root,diagnostics),cfg=await config(root),middleware=rs.map(mw).filter(Boolean) as any[],endpoints:Endpoint[]=[];const pageDirs=new Set(rs.filter(r=>/^(src\/)?app\/.*\/page\.[jt]sx?$/.test(r.file)).map(r=>path.posix.dirname(r.file)));
  for (const r of rs) {
    const app = /^(src\/)?app\//.test(r.file) && /\/route\.[jt]sx?$/.test(r.file), pages = /^(src\/)?pages\/api\//.test(r.file);
    if (!app && !pages) continue;
    const route = filePath(r.file, app);
    if (route.unsupported) { diagnostics.push(createDiagnostic('MT-R005', { feature: 'Next.js parallel or intercepting route segment ' + route.unsupported + ' is not supported' }, { file: r.file, line: 1, column: 0 })); continue; }
    if (!route.path) continue;
    if (app && pageDirs.has(path.posix.dirname(r.file))) diagnostics.push(createDiagnostic('MT-R005', { feature: 'page.tsx and route.ts conflict at the same route segment' }, { file: r.file, line: 1, column: 0 }));
    const found: { items: Array<{ method: HttpMethod; node: any; wrapper?: string; handler?: Rec }>; uncertain: boolean } = app ? { items: appMethods(r, rs), uncertain: false } : (() => { const p = pageMethods(r); return { items: p.methods.map(method => ({ method, node: p.node })), uncertain: p.uncertain }; })();
    for (const item of found.items) {
      const source = item.handler ?? r;
      const declaration = item.handler ? item.handler.ast.program.body.find((statement: any) => statement.type === 'ExportNamedDeclaration' && (statement.declaration?.id?.name === item.method || statement.declaration?.declarations?.some((entry: any) => entry.id?.name === item.method))) : item.node;
      const ev = evidence(source, declaration ?? item.node);
      const pathParams = [...route.path.matchAll(/:([A-Za-z0-9_]+)\*?\??/g)].map(match => ({ name: match[1]!, in: 'path' as const, required: true, provenance: pos(item.node, r.file, 'resolved') }));
      const ep: Endpoint = { id: generateEndpointId(item.method, cfg.base + route.path), method: item.method, path: cfg.base + route.path, ...ev, params: [...ev.params, ...pathParams.filter(param => !ev.params.some(found => found.name === param.name && found.in === 'path'))], responses: [], middleware: [], provenance: pos(item.node, r.file), confidence: found.uncertain ? 'uncertain' : 'confirmed', ...(found.uncertain ? { confidenceReason: 'MT-I001' as const } : {}), ...(item.wrapper ? { description: 'Wrapper: ' + item.wrapper } : pages && pagesBodyParserDisabled(r) ? { description: 'Next.js API bodyParser disabled' } : {}) };
      for (const m of middleware) { const hit = !m.matcher || m.matcher.some((x: string) => covered(x, route.path!)); if (hit) { ep.middleware.push({ name: 'middleware', provenance: pos(r.ast.program, 'middleware', 'declared') }); if (m.auth && m.auth.type !== 'none') ep.auth = m.auth; } if (m.uncertain) { ep.confidence = 'uncertain'; ep.confidenceReason = 'MT-I002'; } }
      if (cfg.dynamic) { ep.confidence = 'uncertain'; ep.confidenceReason = 'MT-R003'; }
      if (/^\/api\/trpc\//.test(route.path)) { ep.confidence = 'uncertain'; ep.confidenceReason = 'MT-I001'; }
      endpoints.push(ep);
    }
  }
  const model:ApiModel={modelVersion:'1.2.0',project:{name:path.basename(root),framework:'nextjs',language:'typescript',root},metadata:{rootDir:root},endpoints:sortEndpoints(endpoints),diagnostics:diagnostics.sort((a,b)=>(a.file??'').localeCompare(b.file??''))};const checked=validateModel(model);if(!checked.success)throw new Error(checked.errors.map((e:{path:string;message:string})=>e.path+': '+e.message).join('; '));return model;
}
