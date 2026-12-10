import { promises as fs } from 'node:fs';
import path from 'node:path';
import { parse } from '@babel/parser';
import traverseModule, { type Binding, type NodePath, type TraverseOptions } from '@babel/traverse';
import type { File, Node } from '@babel/types';
import { CONFIG_FILE_BYTES, createDiagnostic, generateEndpointId, readBoundedFile, sortEndpoints, type ApiModel, type AuthDefinition, type Diagnostic, type Effect, type EffectEvidence, type Endpoint, type HttpMethod, type MiddlewareEntry } from '@mantis/core';

type Traverse = (node: Node | Node[], options: TraverseOptions) => void;
const traverse = (typeof traverseModule === 'function' ? traverseModule : traverseModule.default) as unknown as Traverse;
const directMethods = new Set(['GET','POST','PUT','PATCH','DELETE','OPTIONS','ALL']);
type SourceRecord = { file:string; display:string; source:string; ast:File };
type RegisteredMiddleware = MiddlewareEntry & { pattern:string; auth?:AuthDefinition };
type Context = { prefix:string; chain:Array<{filePath:string;line:number}>; app:Binding; middleware:RegisteredMiddleware[]; uncertainPrefix?:boolean };
type EffectSignal = { effect:Extract<Effect,'write'|'destructive'>; signal:string; line:number };

function middlewareName(node: Node): string | undefined {
  if (node.type === 'Identifier') return node.name;
  if (node.type === 'CallExpression') return middlewareName(node.callee);
  if (node.type === 'MemberExpression' && !node.computed && node.property.type === 'Identifier') return node.property.name;
  return undefined;
}
function rejectsUnauthorized(node:Node):boolean {
  const stack:unknown[]=[node];
  while(stack.length) { const current=stack.pop(); if(!current || typeof current !== 'object') continue; if(Array.isArray(current)) { stack.push(...current); continue; } const candidate=current as Node; if((candidate.type === 'NumericLiteral' && candidate.value === 401) || (candidate.type === 'StringLiteral' && candidate.value === '401')) return true; for(const [key,value] of Object.entries(candidate)) if(key !== 'loc' && key !== 'comments' && key !== 'tokens' && value && typeof value === 'object') stack.push(value); }
  return false;
}
function authForMiddleware(name:string|undefined, file:string, node:Node): AuthDefinition | undefined {
  if (!name) return rejectsUnauthorized(node) ? {type:'custom',evidence:{...locations(file,node),signal:'http:401'}} : undefined;
  const lower=name.toLowerCase();
  const signal = (lower === 'jwt' || lower === 'bearerauth' || lower === 'jwtauth' || lower === 'verifywithjwk') ? name : undefined;
  if (signal) return {type:'bearer',evidence:{...locations(file,node),signal}};
  if (lower === 'basicauth') return {type:'custom',evidence:{...locations(file,node),signal:name}};
  if (/^(auth|authenticate|requireauth|isauthenticated|protect|verifytoken|ensureloggedin)$/i.test(name)) return {type:'custom',evidence:{...locations(file,node),signal:`name:${name}`}};
  return undefined;
}
function middlewareMatches(pattern:string, routePath:string):boolean {
  if (pattern === '*' || pattern === '/*') return true;
  if (pattern.endsWith('/*')) return routePath === pattern.slice(0,-2) || routePath.startsWith(pattern.slice(0,-1));
  return pattern === routePath;
}
function appliedMiddleware(context:Context, routePath:string):RegisteredMiddleware[] { return context.middleware.filter(entry=>middlewareMatches(entry.pattern,routePath)); }

function text(node: Node | null | undefined, scope: NodePath['scope'], seen=new Set<Binding>()): string | undefined {
  if (!node) return; if (node.type === 'StringLiteral') return node.value;
  if (node.type === 'TSAsExpression' || node.type === 'TSTypeAssertion') return text(node.expression,scope,seen);
  if (node.type === 'TemplateLiteral' && !node.expressions.length) return node.quasis[0]?.value.cooked ?? '';
  if (node.type === 'BinaryExpression' && node.operator === '+') { const a=text(node.left,scope,new Set(seen)),b=text(node.right,scope,new Set(seen)); return a===undefined||b===undefined ? undefined:a+b; }
  if (node.type === 'Identifier') { const b=scope.getBinding(node.name); if (!b?.constant || b.kind !== 'const' || seen.has(b) || !b.path.isVariableDeclarator()) return undefined; seen.add(b); return text(b.path.node.init, b.path.scope, seen); }
  return undefined;
}
function locations(file:string, node:Node) { return {filePath:file,line:node.loc?.start.line ?? 1,column:node.loc?.start.column ?? 0}; }
function memberParts(node:Node):string[] {
  if(node.type === 'Identifier') return [node.name];
  if(node.type !== 'MemberExpression' || node.computed) return [];
  const property=node.property.type === 'Identifier' ? node.property.name : node.property.type === 'StringLiteral' ? node.property.value : undefined;
  return property ? [...memberParts(node.object as Node),property] : [];
}
function effectSignal(node:Node):EffectSignal|undefined {
  if(node.type !== 'CallExpression') return;
  const line=node.loc?.start.line??1, callee=node.callee;
  if(callee.type === 'Identifier') {
    if(callee.name === 'fetch') { const options=node.arguments[1]; if(options?.type === 'ObjectExpression') for(const property of options.properties) if(property.type === 'ObjectProperty' && (property.key.type === 'Identifier' ? property.key.name : property.key.type === 'StringLiteral' ? property.key.value : '') === 'method' && property.value.type === 'StringLiteral') { const method=property.value.value.toUpperCase(); if(method === 'DELETE') return {effect:'destructive',signal:'fetch:DELETE',line}; if(['POST','PUT','PATCH'].includes(method)) return {effect:'write',signal:`fetch:${method}`,line}; } }
    if(['unlink','unlinkSync','rm','rmSync','rmdir','rmdirSync'].includes(callee.name)) return {effect:'destructive',signal:`fs:${callee.name}`,line};
    if(['writeFile','writeFileSync','appendFile','appendFileSync','copyFile','copyFileSync'].includes(callee.name)) return {effect:'write',signal:`fs:${callee.name}`,line};
    return;
  }
  if(callee.type !== 'MemberExpression') return;
  const property=callee.property.type === 'Identifier' ? callee.property.name : callee.property.type === 'StringLiteral' ? callee.property.value : undefined;
  if(!property) return;
  const chain=memberParts(callee.object as Node), root=(chain[0]??'').toLowerCase(), full=chain.join('.').toLowerCase();
  if(['fs','fspromises','promises'].includes(root)||chain.includes('fs')) { if(['unlink','unlinkSync','rm','rmSync','rmdir','rmdirSync'].includes(property)) return {effect:'destructive',signal:`fs:${property}`,line}; if(['writeFile','writeFileSync','appendFile','appendFileSync','copyFile','copyFileSync'].includes(property)) return {effect:'write',signal:`fs:${property}`,line}; }
  if(root.includes('axios')||chain.includes('axios')) { const method=property.toLowerCase(); if(method === 'delete') return {effect:'destructive',signal:'axios:delete',line}; if(['post','put','patch'].includes(method)) return {effect:'write',signal:`axios:${method}`,line}; }
  if(['delete','deleteMany','deleteOne','destroy','truncate','del','remove'].includes(property)) return {effect:'destructive',signal:`${full.includes('prisma')?'prisma':'db'}:${property}`,line};
  if(['create','createMany','insert','insertMany','update','updateMany','upsert','save','bulkCreate'].includes(property)) return {effect:'write',signal:`${full.includes('prisma')?'prisma':'db'}:${property}`,line};
  if((/queue|job|worker|producer|bull/.test(root)||/queue|job|worker|producer|bull/.test(full)) && ['add','publish','enqueue','send'].includes(property)) return {effect:'write',signal:`queue:${property}`,line};
  if((/mail|email|smtp|transport/.test(root)||/mail|email|smtp|transport/.test(full)) && ['sendMail','send','sendMessage'].includes(property)) return {effect:'write',signal:`email:${property}`,line};
  return undefined;
}
function inferEffect(handler:Node|undefined, file:string):{effect:Effect;effectEvidence?:EffectEvidence} {
  if(!handler) return {effect:'unknown'};
  const signals:EffectSignal[]=[]; const stack:unknown[]=[handler];
  while(stack.length) { const current=stack.pop(); if(!current||typeof current !== 'object') continue; if(Array.isArray(current)) { stack.push(...current); continue; } const node=current as Node; const signal=effectSignal(node); if(signal) signals.push(signal); for(const [key,value] of Object.entries(node)) if(key !== 'loc' && key !== 'comments' && key !== 'tokens' && value&&typeof value === 'object') stack.push(value); }
  if(!signals.length) return {effect:'unknown'};
  signals.sort((a,b)=>(a.effect===b.effect?a.line-b.line:a.effect==='destructive'?-1:1)); const best=signals[0]!;
  return {effect:best.effect,effectEvidence:{filePath:file,line:best.line,signal:best.signal}};
}
function requestInputs(handler: Node | undefined, endpoint: Endpoint, file:string): void {
  if (!handler) return;
  const stack: unknown[]=[handler];
  while(stack.length) { const node=stack.pop(); if(!node || typeof node !== 'object') continue; if(Array.isArray(node)) { stack.push(...node); continue; } const candidate=node as Node & {callee?:Node;arguments?:Node[]};
    if(candidate.type === 'CallExpression') { const c=candidate.callee; if (!c || c.type !== 'MemberExpression' || c.computed || c.property.type !== 'Identifier') { /* continue descending */ } else {
    const method=c.property.name; const req=c.object;
    if (req.type === 'MemberExpression' && !req.computed && req.property.type === 'Identifier' && req.property.name === 'req') {
    const kind: globalThis.Record<string,'path'|'query'|'header'|'body'> = {param:'path',query:'query',queries:'query',header:'header',json:'body',parseBody:'body',formData:'body',valid:'body'};
    if (kind[method]) { const first=candidate.arguments?.[0]; const validLocation=first?.type === 'StringLiteral' ? ({param:'path',query:'query',queries:'query',header:'header'} as const)[first.value] : undefined; const name=first?.type === 'StringLiteral' ? first.value : method;
    const generic=(candidate as Node & {typeParameters?:{params?:Node[]}}).typeParameters?.params?.[0]; const type=method === 'json' && generic?.type === 'TSTypeReference' && generic.typeName.type === 'Identifier' ? generic.typeName.name : undefined;
    endpoint.params.push({name,in:method === 'valid' && validLocation ? validLocation : kind[method],required:'unknown',...(type?{type}:{}),provenance:{kind:'inferred',...locations(file,candidate)}}); }
    }
    }}
    for(const [key,value] of Object.entries(candidate)) if(key !== 'loc' && key !== 'comments' && key !== 'tokens' && value && typeof value === 'object') stack.push(value);
  }
}
function validatorInputs(nodes: Node[], endpoint: Endpoint, file:string): void {
  for (const node of nodes) {
    if (node.type !== 'CallExpression' || node.callee.type !== 'Identifier' || !['validator','zValidator','vValidator','sValidator','tbValidator'].includes(node.callee.name)) continue;
    const target=node.arguments[0]; if (target?.type !== 'StringLiteral') continue;
    const location=({param:'path',query:'query',queries:'query',header:'header',json:'body',form:'body'} as const)[target.value] ?? 'body';
    endpoint.params.push({name:target.value,in:location,required:'unknown',provenance:{kind:'inferred',...locations(file,node)}});
  }
}
async function files(root:string, dir='', result:string[]=[]):Promise<string[]> { let entries:import('node:fs').Dirent[]; try { entries=await fs.readdir(path.join(root,dir),{withFileTypes:true}); } catch { return result; } for(const e of entries.sort((a,b)=>a.name.localeCompare(b.name))) { const rel=path.join(dir,e.name); if(e.isDirectory()&&!['node_modules','.git','dist','build','coverage','.worktrees'].includes(e.name)) await files(root,rel,result); else if(e.isFile()&&/\.[cm]?[jt]s$/.test(e.name)&&!/\.d\.[cm]?ts$/.test(e.name)) result.push(rel); } return result; }
function isHono(binding:Binding | undefined):boolean { if(!binding?.constant || !binding.path.isImportSpecifier()) return false; const decl=binding.path.parentPath; return !!decl?.isImportDeclaration() && decl.node.source.value === 'hono' && binding.path.node.imported.type === 'Identifier' && binding.path.node.imported.name === 'Hono'; }
function isFactoryCreator(binding:Binding | undefined):boolean { if(!binding?.constant || !binding.path.isImportSpecifier()) return false; const decl=binding.path.parentPath; return !!decl?.isImportDeclaration() && decl.node.source.value === 'hono/factory' && binding.path.node.imported.type === 'Identifier' && binding.path.node.imported.name === 'createFactory'; }
function isFactory(binding:Binding | undefined):boolean { return !!binding?.constant && binding.path.isVariableDeclarator() && binding.path.node.init?.type === 'CallExpression' && binding.path.node.init.callee.type === 'Identifier' && isFactoryCreator(binding.path.scope.getBinding(binding.path.node.init.callee.name)); }
function isFactoryApp(node:Node | null | undefined, scope:NodePath['scope']):boolean { return !!node && node.type === 'CallExpression' && node.callee.type === 'MemberExpression' && !node.callee.computed && node.callee.property.type === 'Identifier' && node.callee.property.name === 'createApp' && node.callee.object.type === 'Identifier' && isFactory(scope.getBinding(node.callee.object.name)); }
function receiverName(node: Node): string | undefined { if(node.type === 'Identifier') return node.name; if(node.type === 'CallExpression' && node.callee.type === 'MemberExpression') return receiverName(node.callee.object); return undefined; }
type AppInit = { ctor:Node; prefixes:Array<{node:Node; value:string|undefined}> };
function appInit(node:Node|null|undefined, scope:NodePath['scope']):AppInit|undefined {
  const prefixes:Array<{node:Node;value:string|undefined}>=[]; let current=node;
  while(current?.type === 'CallExpression' && current.callee.type === 'MemberExpression' && !current.callee.computed && current.callee.property.type === 'Identifier' && current.callee.property.name === 'basePath') { prefixes.unshift({node:current,value:text(current.arguments[0] as Node,scope)}); current=current.callee.object; }
  if(current?.type === 'NewExpression' || isFactoryApp(current,scope)) return {ctor:current as Node,prefixes};
  return undefined;
}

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
  const exportedPrefixes=new Map<string,Map<string,string>>();
  for (const record of records) { const prefixes=new Map<string,string>(); traverse(record.ast,{ VariableDeclarator(p) { if(p.node.id.type !== 'Identifier' || !p.parentPath?.parentPath?.isExportNamedDeclaration()) return; const init=appInit(p.node.init,p.scope), ctor=init?.ctor; const honoApp=!!ctor && ctor.type === 'NewExpression' && ctor.callee.type === 'Identifier' && isHono(p.scope.getBinding(ctor.callee.name)); if(honoApp || isFactoryApp(ctor,p.scope)) prefixes.set(p.node.id.name,init!.prefixes.map(prefix=>prefix.value??'').join('')); }}); exportedPrefixes.set(record.file.split(path.sep).join('/'),prefixes); }
  for(const record of records) {
    const apps=new Map<Binding,Context>();
    const endpointContexts=new Map<Endpoint,Context>();
    traverse(record.ast,{ VariableDeclarator(p) { if(p.node.id.type !== 'Identifier') return; const init=appInit(p.node.init,p.scope), ctor=init?.ctor; const honoApp=!!ctor && ctor.type === 'NewExpression' && ctor.callee.type === 'Identifier' && isHono(p.scope.getBinding(ctor.callee.name)); if(!init || (!honoApp && !isFactoryApp(ctor,p.scope))) return; const b=p.scope.getBinding(p.node.id.name); const imported=importedPrefixes.get(record.file.split(path.sep).join('/')); if(b?.constant) apps.set(b,{prefix:`${imported?.prefix??''}${init.prefixes.map(prefix=>prefix.value??'').join('')}`,chain:[...(imported?.chain??[]),...init.prefixes.map(prefix=>({filePath:record.display,line:prefix.node.loc?.start.line??1}))],app:b,middleware:[],uncertainPrefix:init.prefixes.some(prefix=>prefix.value===undefined)}); }});
    traverse(record.ast,{ CallExpression(p) {
      const call=p.node, callee=call.callee; if(callee.type !== 'MemberExpression' || callee.computed || callee.property.type !== 'Identifier') return; const receiver=receiverName(callee.object); const binding=receiver ? p.scope.getBinding(receiver):undefined, context=binding ? apps.get(binding):undefined; if(!context) return; const method=callee.property.name;
      if(method === 'basePath') { const prefix=text(call.arguments[0] as Node,p.scope); if(prefix !== undefined) { context.prefix+=prefix; context.chain=[...context.chain,{filePath:record.display,line:call.loc?.start.line??1}]; } else { context.uncertainPrefix=true; diagnostics.push(createDiagnostic('MT-R003',{rawExpression:record.source.slice(call.arguments[0]?.start??0,call.arguments[0]?.end??0)},{...locations(record.display,call)})); } return; }
      if(method === 'route') { const prefix=text(call.arguments[0] as Node,p.scope); const child=call.arguments[1]?.type === 'Identifier' ? p.scope.getBinding(call.arguments[1].name) : undefined; let childContext=child ? apps.get(child) : undefined; const imported=child && (child.path.isImportDefaultSpecifier() || child.path.isImportSpecifier()) && child.path.parentPath?.isImportDeclaration() ? importTarget(record.file,child.path.parentPath.node.source.value) : undefined; if (imported && child && !childContext) { const name=child.path.isImportSpecifier() && child.path.node.imported.type === 'Identifier' ? child.path.node.imported.name : 'default'; childContext={prefix:exportedPrefixes.get(imported)?.get(name) ?? '',chain:[],app:child,middleware:[]}; apps.set(child,childContext); } if(prefix === undefined || (!childContext && !imported)) diagnostics.push(createDiagnostic('MT-R003',{rawExpression:'dynamic or unresolved Hono sub-app registration'},{...locations(record.display,call)})); else { if(childContext) { const priorPrefix=childContext.prefix; const childMiddleware=childContext.middleware.map(entry=>({...entry,pattern:entry.pattern === '*' ? '*' : `${context.prefix}${prefix}${entry.pattern.slice(priorPrefix.length)}`})); childContext.prefix=`${context.prefix}${prefix}${childContext.prefix}`; childContext.chain=[...context.chain,{filePath:record.display,line:call.loc?.start.line??1}]; childContext.middleware=[...context.middleware,...childMiddleware]; childContext.uncertainPrefix=!!(childContext.uncertainPrefix||context.uncertainPrefix); for(const [endpoint, endpointContext] of endpointContexts) if(endpointContext === childContext) { endpoint.path=`${context.prefix}${prefix}${endpoint.path.slice(priorPrefix.length)}` || '/'; endpoint.id=generateEndpointId(endpoint.method,endpoint.path); endpoint.mountChain=childContext.chain.length ? childContext.chain : undefined; const applied=appliedMiddleware(childContext,endpoint.path); endpoint.middleware=applied.map(({name,provenance})=>({name,provenance})); endpoint.auth=applied.find(entry=>entry.auth)?.auth ?? {type:'unknown'}; } } if(imported) importedPrefixes.set(imported,{prefix:`${context.prefix}${prefix}`,chain:[...context.chain,{filePath:record.display,line:call.loc?.start.line??1}]}); } return; }
      if(method === 'mount') { diagnostics.push(createDiagnostic('MT-R003',{rawExpression:'foreign Hono mount may register routes not included in this scan'},{...locations(record.display,call)})); return; }
      if(method === 'notFound' || method === 'onError') return;
      if(method === 'use') { const first=call.arguments[0] as Node|undefined; const pattern=text(first,p.scope); const dynamicPattern=pattern === undefined && call.arguments.length > 1; const handlers=(pattern === undefined ? (dynamicPattern ? call.arguments.slice(1) : call.arguments) : call.arguments.slice(1)) as Node[]; if(dynamicPattern) diagnostics.push(createDiagnostic('MT-R003',{rawExpression:record.source.slice(first?.start??0,first?.end??0)},{...locations(record.display,call)})); const localPattern=pattern ?? (dynamicPattern ? undefined : '*'); for(const handler of handlers) { const name=middlewareName(handler) ?? (rejectsUnauthorized(handler) ? '401-middleware' : undefined); if(!name || localPattern === undefined) continue; context.middleware.push({name,pattern:localPattern === '*' ? '*' : `${context.prefix}${localPattern}`,provenance:{kind:'literal',...locations(record.display,call)},auth:authForMiddleware(middlewareName(handler),record.display,handler)}); } return; }
      const add=(rawMethod:string, rawPath:Node|undefined, handler:Node|undefined) => { const resolved=text(rawPath,p.scope), local=resolved ?? `/<${record.source.slice(rawPath?.start??0,rawPath?.end??0).replace(/\s+/g,' ').slice(0,60)}>`; const paths=rawPath?.type === 'ArrayExpression' ? rawPath.elements.map(n => { const value=text(n as Node,p.scope); return value ?? `/<${record.source.slice(n?.start??0,n?.end??0).replace(/\s+/g,' ').slice(0,60)}>`; }) : [local]; const methods=rawMethod==='ALL'?['GET','POST','PUT','PATCH','DELETE','OPTIONS']:rawMethod.split(','); const conditional=!!p.findParent(x=>x.isIfStatement()||x.isLoop()||x.isConditionalExpression()||x.isLogicalExpression()); const unresolvedPath=resolved===undefined || (rawPath?.type === 'ArrayExpression' && paths.some(value=>value.startsWith('/<'))); if(unresolvedPath) diagnostics.push(createDiagnostic('MT-R003',{rawExpression:record.source.slice(rawPath?.start??0,rawPath?.end??0)},{...locations(record.display,call)})); if(conditional) diagnostics.push(createDiagnostic('MT-R003',{rawExpression:'conditional or loop Hono route registration may not execute'},{...locations(record.display,call)})); for(const m of methods) for(const localPath of paths) { const routePath=`${context.prefix}${localPath}`||'/'; const special=/\*|\{.+\}/.test(routePath); if(special) diagnostics.push(createDiagnostic('MT-R003',{rawExpression:'wildcard or regex Hono path matching is not represented by the model'},{...locations(record.display,call)})); const uncertain=unresolvedPath||conditional||special||context.uncertainPrefix; const applied=appliedMiddleware(context,routePath), inferred=inferEffect(handler,record.display); const endpoint:Endpoint={id:generateEndpointId(m,routePath),method:m as HttpMethod,path:routePath,...(context.chain.length?{mountChain:context.chain}:{}),auth:applied.find(entry=>entry.auth)?.auth ?? {type:'unknown'},effect:inferred.effect,...(inferred.effectEvidence?{effectEvidence:inferred.effectEvidence}:{}),params:[...routePath.matchAll(/:([A-Za-z0-9_]+)/g)].map(x=>({name:x[1]!,in:'path',required:!routePath.includes(`${x[0]}?`),provenance:{kind:'literal',...locations(record.display,call)}})),responses:[],middleware:applied.map(({name,provenance})=>({name,provenance})),provenance:{kind:unresolvedPath?'unresolved':'literal',...locations(record.display,call)},confidence:uncertain?'uncertain':'confirmed',confidenceReason:uncertain?'MT-R003':null}; requestInputs(handler,endpoint,record.display); validatorInputs(call.arguments as Node[],endpoint,record.display); endpoints.push(endpoint); endpointContexts.set(endpoint,context); } };
      if(directMethods.has(method.toUpperCase())) add(method.toUpperCase(),call.arguments[0] as Node,call.arguments[call.arguments.length-1] as Node);
      else if(method === 'on') { const raw=call.arguments[0], paths=call.arguments[1]; const ms=raw?.type==='ArrayExpression'?raw.elements.map(n=>text(n as Node,p.scope)).filter((v):v is string=>!!v):[text(raw as Node,p.scope)].filter((v):v is string=>!!v); if(paths?.type==='ArrayExpression') for(const m of ms) for(const route of paths.elements) add(m,route as Node,call.arguments[call.arguments.length-1] as Node); else for(const m of ms) add(m,paths as Node,call.arguments[call.arguments.length-1] as Node); }
    }});
  }
  const unique=new Map<string,Endpoint>(); for(const e of endpoints) if(!unique.has(e.id)) unique.set(e.id,e); else diagnostics.push(createDiagnostic('MT-R003',{rawExpression:`duplicate route ${e.id}; declarations cannot be represented uniquely`},{file:e.provenance.filePath,line:e.provenance.line,column:e.provenance.column}));
  diagnostics.sort((a,b)=>(a.file??'').localeCompare(b.file??'')||(a.line??0)-(b.line??0)||a.code.localeCompare(b.code)); return {modelVersion:'1.2.0',project:{name,framework:'hono',language:'javascript',root:displayRoot},endpoints:sortEndpoints([...unique.values()]),diagnostics};
}
