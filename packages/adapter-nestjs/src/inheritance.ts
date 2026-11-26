import type { ClassDeclaration, ClassMethod, Node } from '@babel/types';
import traverseModule, { type TraverseOptions } from '@babel/traverse';
import type { SourceRecord } from './dto-extractor.js';

type Traverse = (node: Node | Node[], options: TraverseOptions) => void;
const traverse = (typeof traverseModule === 'function' ? traverseModule : traverseModule.default) as unknown as Traverse;

/**
 * Traverses controller class inheritance hierarchy and resolves inherited methods.
 * Child methods override base methods if they share the same key name.
 */
export function resolveClassMethodsWithInheritance(
  classDecl: ClassDeclaration,
  records: SourceRecord[],
  seen = new Set<string>(),
): ClassMethod[] {
  const currentClassName = classDecl.id?.name;
  if (currentClassName) {
    if (seen.has(currentClassName)) return [];
    seen.add(currentClassName);
  }

  const childMethods: ClassMethod[] = [];
  const childMethodNames = new Set<string>();

  for (const member of classDecl.body.body) {
    if (member.type === 'ClassMethod') {
      childMethods.push(member);
      if (member.key.type === 'Identifier') childMethodNames.add(member.key.name);
      else if (member.key.type === 'StringLiteral') childMethodNames.add(member.key.value);
    }
  }

  // Check superClass
  if (!classDecl.superClass || classDecl.superClass.type !== 'Identifier') {
    return childMethods;
  }

  const superName = classDecl.superClass.name;
  let baseClassDecl: ClassDeclaration | undefined;

  for (const record of records) {
    traverse(record.ast, {
      ClassDeclaration(p) {
        if (p.node.id?.name === superName) {
          baseClassDecl = p.node;
          p.stop();
        }
      },
    });
    if (baseClassDecl) break;
  }

  if (!baseClassDecl) return childMethods;

  const baseMethods = resolveClassMethodsWithInheritance(baseClassDecl, records, new Set(seen));
  const inheritedMethods: ClassMethod[] = [];

  for (const baseMethod of baseMethods) {
    let name: string | undefined;
    if (baseMethod.key.type === 'Identifier') name = baseMethod.key.name;
    else if (baseMethod.key.type === 'StringLiteral') name = baseMethod.key.value;
    if (name && !childMethodNames.has(name)) {
      inheritedMethods.push(baseMethod);
    }
  }

  return [...childMethods, ...inheritedMethods];
}
