import { promises as fs } from 'node:fs';
import path from 'node:path';
import { parse } from '@babel/parser';
import traverseModule, { type Binding, type NodePath, type TraverseOptions } from '@babel/traverse';
import type { File, Node } from '@babel/types';
import { CONFIG_FILE_BYTES, createDiagnostic, generateEndpointId, readBoundedFile, sortEndpoints, type ApiModel, type Diagnostic, type Endpoint, type HttpMethod } from '@mantis/core';

type Traverse = (node: Node | Node[], options: TraverseOptions) => void;
const traverse = (typeof traverseModule === 'function' ? traverseModule : traverseModule.default) as unknown as Traverse;
const directMethods = new Set(['GET','POST','PUT','PATCH','DELETE','OPTIONS','ALL']);
type SourceRecord = { file:string; display:string; source:string; ast:File };
type Context = { prefix:string; chain:Array<{filePath:string;line:number}>; app:Binding };

function text(node: Node | null | undefined, scope: NodePath['scope'], seen=new Set<Binding>()): string | undefined {
  if (!node) return; if (node.type === 'StringLiteral') return node.value;
  if (node.type === 'TSAsExpression' || node.type === 'TSTypeAssertion') return text(node.expression,scope,seen);
  if (node.type === 'TemplateLiteral' && !node.expressions.length) return node.quasis[0]?.value.cooked ?? '';
  if (node.type === 'BinaryExpression' && node.operator === '+') { const a=text(node.left,scope,new Set(seen)),b=text(node.right,scope,new Set(seen)); return a===undefined||b===undefined ? undefined:a+b; }
  if (node.type === 'Identifier') { const b=scope.getBinding(node.name); if (!b?.constant || b.kind !== 'const' || seen.has(b) || !b.path.isVariableDeclarator()) return undefined; seen.add(b); return text(b.path.node.init, b.path.scope, seen); }
  return undefined;
}
function locations(file:string, node:Node) { return {filePath:file,line:node.loc?.start.line ?? 1,column:node.loc?.start.column ?? 0}; }
function requestInputs(handler: Node | undefined, endpoint: Endpoint, file:string): void {
  if (!handler) return;
  const stack: unknown[]=[handler];
  while(stack.length) { const node=stack.pop(); if(!node || typeof node !== 'object') continue; if(Array.isArray(node)) { stack.push(...node); continue; } const candidate=node as Node & {callee?:Node;arguments?:Node[]};
    if(candidate.type === 'CallExpression') { const c=candidate.callee; if (!c || c.type !== 'MemberExpression' || c.computed || c.property.type !== 'Identifier') { /* continue descending */ } else {
    const method=c.property.name; const req=c.object;
    if (req.type === 'MemberExpression' && !req.computed && req.property.type === 'Identifier' && req.property.name === 'req') {
    const kind: globalThis.Record<string,'path'|'query'|'header'|'body'> = {param:'path',query:'query',queries:'query',header:'header',json:'body',parseBody:'body',formData:'body',valid:'body'};
    if (kind[method]) { const first=candidate.arguments?.[0]; const name=first?.type === 'StringLiteral' ? first.value : method === 'param' || method === 'query' ? undefined : method;
    if (name) endpoint.params.push({name,in:kind[method],required:'unknown',provenance:{kind:'inferred',...locations(file,candidate)}}); }
    }
    }}
    for(const [key,value] of Object.entries(candidate)) if(key !== 'loc' && key !== 'comments' && key !== 'tokens' && value && typeof value === 'object') stack.push(value);
  }
}
async function files(root:string, dir='', result:string[]=[]):Promise<string[]> { let entries:import('node:fs').Dirent[]; try { entries=await fs.readdir(path.join(root,dir),{withFileTypes:true}); } catch { return result; } for(const e of entries.sort((a,b)=>a.name.localeCompare(b.name))) { const rel=path.join(dir,e.name); if(e.isDirectory()&&!['node_modules','.git','dist','build','coverage','.worktrees'].includes(e.name)) await files(root,rel,result); else if(e.isFile()&&/\.[cm]?[jt]s$/.test(e.name)&&!/\.d\.[cm]?ts$/.test(e.name)) result.push(rel); } return result; }
function isHono(binding:Binding | undefined):boolean { if(!binding?.constant || !binding.path.isImportSpecifier()) return false; const decl=binding.path.parentPath; return !!decl?.isImportDeclaration() && decl.node.source.value === 'hono' && binding.path.node.imported.type === 'Identifier' && binding.path.node.imported.name === 'Hono'; }
function receiverName(node: Node): string | undefined { if(node.type === 'Identifier') return node.name; if(node.type === 'CallExpression' && node.callee.type === 'MemberExpression') return receiverName(node.callee.object); return undefined; }

export async function scanHono(root:string):Promise<ApiModel> {
  const absolute=path.resolve(root), displayRoot=path.relative(process.cwd(),absolute).split(path.sep).join('/')||'.'; let name=path.basename(absolute); try { name=(JSON.parse(await readBoundedFile(path.join(absolute,'package.json'),'manifest',CONFIG_FILE_BYTES)) as {name?:string}).name||name; } catch { /* fallback */ }
  const diagnostics:Diagnostic[]=[createDiagnostic('MT-R003',{rawExpression:'Hono route discovery is incomplete: dynamic registrations and foreign mounts may hide routes'},{file:displayRoot})]; const records:SourceRecord[]=[];
  for(const file of await files(absolute)) { const display=path.join(displayRoot,file).split(path.sep).join('/'); try { const source=await readBoundedFile(path.join(absolute,file),'source',CONFIG_FILE_BYTES); records.push({file,display,source,ast:parse(source,{sourceType:'unambiguous',plugins:['typescript','jsx']})}); } catch(error) { const e=error as Error & {loc?:{line:number;column:number}}; diagnostics.push(createDiagnostic('MT-P001',{file:display,reason:e.message},{file:display,line:e.loc?.line??1,column:e.loc?.column??0})); } }
  const endpoints:Endpoint[]=[];
  const importedPrefixes=new Map<string,{prefix:string;chain:Array<{filePath:string;line:number}>}>();
  const recordFiles=new Set(records.map(record=>record.file.split(path.sep).join('/')));
  const importTarget=(from:string, specifier:string):string|undefined => {
    if(!specifier.startsWith('.')) return undefined; const base=path.posix.normalize(path.posix.join(path.posix.dirname(from.split(path.sep).join('/')),specifier));
    return [base,`${base}.ts`,`${base}.js`,`${base}/index.ts`,`${base}/index.js`].find(candidate=>recordFiles.has(candidate));
  };
  for(const record of records) {
    const apps=new Map<Binding,Context>();
    traverse(record.ast,{ VariableDeclarator(p) { if(p.node.id.type !== 'Identifier') return; const init=p.node.init; const ctor=init?.type === 'NewExpression' ? init : init?.type === 'CallExpression' && init.callee.type === 'MemberExpression' && !init.callee.computed && init.callee.property.type === 'Identifier' && init.callee.property.name === 'basePath' && init.callee.object.type === 'NewExpression' ? init.callee.object : undefined; if(!ctor || ctor.callee.type !== 'Identifier' || !isHono(p.scope.getBinding(ctor.callee.name))) return; const b=p.scope.getBinding(p.node.id.name); const imported=importedPrefixes.get(record.file.split(path.sep).join('/')); if(b?.constant) apps.set(b,{prefix:`${imported?.prefix??''}${init?.type === 'CallExpression' ? text(init.arguments[0] as Node,p.scope) ?? '' : ''}`,chain:imported?.chain??[],app:b}); }});
    traverse(record.ast,{ CallExpression(p) {
      const call=p.node, callee=call.callee; if(callee.type !== 'MemberExpression' || callee.computed || callee.property.type !== 'Identifier') return; const receiver=receiverName(callee.object); const binding=receiver ? p.scope.getBinding(receiver):undefined, context=binding ? apps.get(binding):undefined; if(!context) return; const method=callee.property.name;
      if(method === 'basePath') { const prefix=text(call.arguments[0] as Node,p.scope); if(prefix !== undefined) context.prefix=prefix; else diagnostics.push(createDiagnostic('MT-R003',{rawExpression:record.source.slice(call.arguments[0]?.start??0,call.arguments[0]?.end??0)},{...locations(record.display,call)})); return; }
      if(method === 'route') { const prefix=text(call.arguments[0] as Node,p.scope); const child=call.arguments[1]?.type === 'Identifier' ? p.scope.getBinding(call.arguments[1].name) : undefined; const childContext=child ? apps.get(child) : undefined; const imported=child?.path.isImportDefaultSpecifier() && child.path.parentPath?.isImportDeclaration() ? importTarget(record.file,child.path.parentPath.node.source.value) : undefined; if(prefix === undefined || (!childContext && !imported)) diagnostics.push(createDiagnostic('MT-R003',{rawExpression:'dynamic or unresolved Hono sub-app registration'},{...locations(record.display,call)})); else if(childContext) { childContext.prefix=`${context.prefix}${prefix}${childContext.prefix}`; childContext.chain=[...context.chain,{filePath:record.display,line:call.loc?.start.line??1}]; } else if(imported) importedPrefixes.set(imported,{prefix:`${context.prefix}${prefix}`,chain:[...context.chain,{filePath:record.display,line:call.loc?.start.line??1}]}); return; }
      if(method === 'mount') { diagnostics.push(createDiagnostic('MT-R003',{rawExpression:'foreign Hono mount may register routes not included in this scan'},{...locations(record.display,call)})); return; }
      if(method === 'notFound' || method === 'onError' || method === 'use') return;
      const add=(rawMethod:string, rawPath:Node|undefined, handler:Node|undefined) => { const resolved=text(rawPath,p.scope), local=resolved ?? `/<${record.source.slice(rawPath?.start??0,rawPath?.end??0).replace(/\s+/g,' ').slice(0,60)}>`; const paths=rawPath?.type === 'ArrayExpression' ? rawPath.elements.map(n=>text(n as Node,p.scope)).filter((v):v is string=>!!v) : [local]; const methods=rawMethod==='ALL'?['GET','POST','PUT','PATCH','DELETE','OPTIONS']:rawMethod.split(','); const conditional=!!p.findParent(x=>x.isIfStatement()||x.isLoop()||x.isConditionalExpression()||x.isLogicalExpression()); if(resolved===undefined) diagnostics.push(createDiagnostic('MT-R003',{rawExpression:record.source.slice(rawPath?.start??0,rawPath?.end??0)},{...locations(record.display,call)})); if(conditional) diagnostics.push(createDiagnostic('MT-R003',{rawExpression:'conditional or loop Hono route registration may not execute'},{...locations(record.display,call)})); for(const m of methods) for(const localPath of paths) { const routePath=`${context.prefix}${localPath}`||'/'; const special=/\*|\{.+\}/.test(routePath); if(special) diagnostics.push(createDiagnostic('MT-R003',{rawExpression:'wildcard or regex Hono path matching is not represented by the model'},{...locations(record.display,call)})); const endpoint:Endpoint={id:generateEndpointId(m,routePath),method:m as HttpMethod,path:routePath,...(context.chain.length?{mountChain:context.chain}:{}),auth:{type:'unknown'},effect:'unknown',params:[...routePath.matchAll(/:([A-Za-z0-9_]+)/g)].map(x=>({name:x[1]!,in:'path',required:!routePath.includes(`${x[0]}?`),provenance:{kind:'literal',...locations(record.display,call)}})),responses:[],middleware:[],provenance:{kind:resolved===undefined?'unresolved':'literal',...locations(record.display,call)},confidence:resolved===undefined||conditional||special?'uncertain':'confirmed',confidenceReason:resolved===undefined||conditional||special?'MT-R003':null}; requestInputs(handler,endpoint,record.display); endpoints.push(endpoint); } };
      if(directMethods.has(method.toUpperCase())) add(method.toUpperCase(),call.arguments[0] as Node,call.arguments[call.arguments.length-1] as Node);
      else if(method === 'on') { const raw=call.arguments[0], paths=call.arguments[1]; const ms=raw?.type==='ArrayExpression'?raw.elements.map(n=>text(n as Node,p.scope)).filter((v):v is string=>!!v):[text(raw as Node,p.scope)].filter((v):v is string=>!!v); if(paths?.type==='ArrayExpression') for(const m of ms) for(const route of paths.elements) add(m,route as Node,call.arguments[call.arguments.length-1] as Node); else for(const m of ms) add(m,paths as Node,call.arguments[call.arguments.length-1] as Node); }
    }});
  }
  const unique=new Map<string,Endpoint>(); for(const e of endpoints) if(!unique.has(e.id)) unique.set(e.id,e); else diagnostics.push(createDiagnostic('MT-R003',{rawExpression:`duplicate route ${e.id}; declarations cannot be represented uniquely`},{file:e.provenance.filePath,line:e.provenance.line,column:e.provenance.column}));
  diagnostics.sort((a,b)=>(a.file??'').localeCompare(b.file??'')||(a.line??0)-(b.line??0)||a.code.localeCompare(b.code)); return {modelVersion:'1.2.0',project:{name,framework:'hono',language:'javascript',root:displayRoot},endpoints:sortEndpoints([...unique.values()]),diagnostics};
}
