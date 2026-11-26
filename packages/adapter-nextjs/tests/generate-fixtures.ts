import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { NextjsAdapter } from '../src/index.js';

const root = path.resolve(import.meta.dirname, '../../../fixtures/nextjs/generated');
const cases = [
  'get','post','put','patch','delete','options','head','wrapped','group','param','catchall','optional-catchall','private','parallel','intercept','conflict','src-app','base-path','pages-index','pages-param','pages-switch','pages-unknown','request-json','search-params','headers','cookies','middleware-all','middleware-array','trpc','malformed',
] as const;
function source(name: string): {file:string; text:string; extra?:Record<string,string>} {
  if (name === 'pages-index') return {file:'pages/api/index.ts',text:"export default function handler(req,res){if(req.method === 'GET') return res.end();}"};
  if (name === 'pages-param') return {file:'pages/api/users/[id].ts',text:"export default function handler(req,res){if(req.method === 'POST') return res.end();}"};
  if (name === 'pages-switch') return {file:'pages/api/switch.ts',text:"export default function handler(req,res){switch(req.method){case 'PUT': return res.end();case 'DELETE':return res.end()}}"};
  if (name === 'pages-unknown') return {file:'pages/api/unknown.ts',text:'export default function handler(req,res){return res.end();}'};
  if (name === 'malformed') return {file:'app/broken/route.ts',text:'export async function GET( {'};
  const folder:Record<string,string>={group:'app/(v1)/group',param:'app/users/[id]',catchall:'app/files/[...slug]', 'optional-catchall':'app/docs/[[...slug]]',private:'app/_secret',parallel:'app/@slot/x',intercept:'app/(.)preview',conflict:'app/conflict', 'src-app':'src/app/source', 'base-path':'app/base',wrapped:'app/wrapped'};
  const dir=folder[name] ?? `app/${name}`;
  const method=name==='post'?'POST':name==='put'?'PUT':name==='patch'?'PATCH':name==='delete'?'DELETE':name==='options'?'OPTIONS':name==='head'?'HEAD':'GET';
  const body=name==='request-json'?'await request.json();':name==='search-params'?"request.nextUrl.searchParams.get('q');":name==='headers'?"request.headers.get('x-token');":name==='cookies'?"request.cookies.get('session');":'';
  const text=name==='wrapped'?"const withAuth=x=>x; export const GET=withAuth(async request=>new Response());":`export async function ${method}(request){${body}return new Response();}`;
  const extra:Record<string,string>={}; if(name==='conflict')extra['app/conflict/page.tsx']='export default function Page(){return null}'; if(name==='base-path')extra['next.config.js']="module.exports={basePath:'/api'}"; if(name==='middleware-all'||name==='middleware-array') { extra['middleware.ts']=name==='middleware-array'?"export const config={matcher:['/middleware-array/:path*']}; export function middleware(){ return null }":"export function middleware(){ return null }"; }
  if(name==='trpc') return {file:'app/api/trpc/[trpc]/route.ts',text:'export async function GET(){return new Response()}',extra};
  return {file:`${dir}/route.ts`,text,extra};
}
await mkdir(root,{recursive:true});
for(const name of cases){const dir=path.join(root,name);const item=source(name);await mkdir(path.dirname(path.join(dir,item.file)),{recursive:true});await writeFile(path.join(dir,'package.json'),JSON.stringify({name:`next-${name}`,dependencies:{next:'16.0.0'}}));await writeFile(path.join(dir,item.file),item.text);for(const [file,text] of Object.entries(item.extra??{})){await mkdir(path.dirname(path.join(dir,file)),{recursive:true});await writeFile(path.join(dir,file),text);}const model=await new NextjsAdapter().scan(dir);const display=path.relative(process.cwd(),dir).split(path.sep).join('/')||'.';await writeFile(path.join(dir,'expected.json'),JSON.stringify(JSON.parse(JSON.stringify(model).split(display).join('<fixture>')),null,2)+'\n');}
