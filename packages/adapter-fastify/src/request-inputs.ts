import type { File, Node } from '@babel/types';
import traverseModule, { type NodePath, type TraverseOptions } from '@babel/traverse';
import type { Endpoint, ParamLocation } from '@mantis/core';
const traverse = (typeof traverseModule === 'function' ? traverseModule : traverseModule.default) as unknown as (node: Node, options: TraverseOptions) => void;
const locations: Record<string, ParamLocation> = { params: 'path', query: 'query', headers: 'header', body: 'body' };
function key(node: Node): string | undefined {
  return node.type === 'Identifier' ? node.name : node.type === 'StringLiteral' ? node.value : undefined;
}
/** Only access rooted in the actual handler request binding is input evidence. */
export function extractRequestInputs(ast: File, handler: Node | undefined, endpoint: Endpoint, file: string): void {
  if (!handler) return;
  traverse(ast, {
    Function(p) {
      if (p.node !== handler) return;
      const first = p.node.params[0];
      const record = (name: string, location: ParamLocation, node: Node) => {
        if (endpoint.params.some(param => param.in === location && param.name === name)) return;
        endpoint.params.push({name, in: location, required: 'unknown', provenance: {kind: 'inferred', filePath: file, line: node.loc?.start.line ?? 1, column: node.loc?.start.column ?? 0}});
      };
      if (first?.type === 'ObjectPattern') {
        for (const part of first.properties) {
          if (part.type !== 'ObjectProperty' || part.computed) continue;
          const location = locations[key(part.key) ?? ''];
          if (!location || part.value.type !== 'ObjectPattern') continue;
          for (const field of part.value.properties) if (field.type === 'ObjectProperty' && !field.computed) {
            const name = key(field.key); if (name) record(name, location, field);
          }
        }
      }
      if (first?.type !== 'Identifier') { p.skip(); return; }
      const request = p.scope.getBinding(first.name);
      const locationOf = (q: NodePath, node: Node): ParamLocation | undefined => {
        if (node.type !== 'MemberExpression' || node.object.type !== 'Identifier' || q.scope.getBinding(node.object.name) !== request) return;
        if (node.computed && node.property.type !== 'StringLiteral') return;
        return locations[key(node.property) ?? ''];
      };
      p.traverse({
        Function(q) { q.skip(); },
        MemberExpression(q) {
          if (q.node.computed && q.node.property.type !== 'StringLiteral') return;
          const location = locationOf(q, q.node.object);
          const name = key(q.node.property);
          if (location && name) record(name, location, q.node);
        },
        VariableDeclarator(q) {
          if (q.node.id.type !== 'ObjectPattern' || !q.node.init) return;
          const location = locationOf(q, q.node.init);
          if (!location) return;
          for (const field of q.node.id.properties) if (field.type === 'ObjectProperty' && !field.computed) {
            const name = key(field.key); if (name) record(name, location, field);
          }
        },
      });
      p.skip();
    },
  });
}
