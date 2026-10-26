import _traverse, { type Scope, type TraverseOptions } from '@babel/traverse';
import type {
  File,
  Node,
  ClassDeclaration,
  ClassExpression,
  ClassMethod,
  ClassProperty,
} from '@babel/types';
import type { ModuleGraph } from '../module-graph.js';

type TraverseFn = (parent: Node | Node[], opts?: TraverseOptions) => void;

const traverse: TraverseFn =
  typeof _traverse === 'function'
    ? (_traverse as unknown as TraverseFn)
    : ((_traverse as unknown as { default: TraverseFn }).default ?? (_traverse as unknown as TraverseFn));

export interface ResolvedHandler {
  resolved: boolean;
  fnNode?: Node;
  fnAst?: File;
  handlerFile?: string;
  handlerFilePathForProvenance?: string;
  handlerCode?: string;
  handlerExprString?: string;
  reason?: string;
  line?: number;
  column?: number;
}

/**
 * Searches an AST for a ClassDeclaration or ClassExpression by class name or default export.
 */
function findClassDeclarationInAst(ast: File, className: string): Node | null {
  let found: Node | null = null;
  traverse(ast, {
    ClassDeclaration(p) {
      if (p.node.id?.name === className) {
        found = p.node;
        p.stop();
      }
    },
    ExportDefaultDeclaration(p) {
      if (className === 'default') {
        const decl = p.node.declaration;
        if (decl.type === 'ClassDeclaration' || decl.type === 'ClassExpression') {
          found = decl;
          p.stop();
        }
      }
    },
  });
  return found;
}

/**
 * Searches a class node for a method or property matching methodName.
 */
export function findMethodInClassNode(
  classNode: Node,
  methodName: string,
  classAst: File,
  classRelFile: string,
  classFilePath: string,
  classCode: string
): ResolvedHandler | null {
  const body = (classNode as ClassDeclaration | ClassExpression).body;
  if (!body || !body.body) return null;

  for (const member of body.body) {
    if (member.type === 'ClassMethod') {
      const method = member as ClassMethod;
      const name =
        method.key.type === 'Identifier'
          ? method.key.name
          : method.key.type === 'StringLiteral'
            ? method.key.value
            : null;
      if (name === methodName) {
        return {
          resolved: true,
          fnNode: method,
          fnAst: classAst,
          handlerFile: classRelFile,
          handlerFilePathForProvenance: classFilePath,
          handlerCode: classCode,
          line: method.loc?.start.line,
          column: method.loc?.start.column,
        };
      }
    }
    if (member.type === 'ClassProperty') {
      const prop = member as ClassProperty;
      const name =
        prop.key.type === 'Identifier'
          ? prop.key.name
          : prop.key.type === 'StringLiteral'
            ? prop.key.value
            : null;
      if (name === methodName && prop.value) {
        if (
          prop.value.type === 'FunctionExpression' ||
          prop.value.type === 'ArrowFunctionExpression'
        ) {
          return {
            resolved: true,
            fnNode: prop.value,
            fnAst: classAst,
            handlerFile: classRelFile,
            handlerFilePathForProvenance: classFilePath,
            handlerCode: classCode,
            line: prop.loc?.start.line,
            column: prop.loc?.start.column,
          };
        }
      }
    }
  }

  return null;
}

/**
 * Resolves the underlying ClassDeclaration for a member expression object
 * (e.g. this, controller, new UserController()).
 */
export function resolveClassForObject(
  objectNode: Node,
  scope: Scope,
  ast: File,
  relFile: string,
  filePathForProvenance: string,
  code: string,
  moduleGraph?: ModuleGraph,
  astCache?: Map<string, { ast: File; code: string }>
): {
  classNode: Node;
  classAst: File;
  classRelFile: string;
  classFilePath: string;
  classCode: string;
} | null {
  // 1. this: look for enclosing class in scope
  if (objectNode.type === 'ThisExpression') {
    let currScope: Scope | null = scope;
    while (currScope) {
      const block = currScope.block;
      if (block.type === 'ClassDeclaration' || block.type === 'ClassExpression') {
        return {
          classNode: block,
          classAst: ast,
          classRelFile: relFile,
          classFilePath: filePathForProvenance,
          classCode: code,
        };
      }
      currScope = currScope.parent;
    }
    return null;
  }

  // 2. new UserController(): direct instantiation
  let className: string | null = null;
  if (objectNode.type === 'NewExpression' && objectNode.callee.type === 'Identifier') {
    className = objectNode.callee.name;
  }

  // 3. controller: variable binding holding new UserController()
  if (objectNode.type === 'Identifier') {
    const binding = scope.getBinding(objectNode.name);
    if (binding) {
      if (binding.path.node.type === 'VariableDeclarator' && binding.path.node.init) {
        const init = binding.path.node.init;
        if (init.type === 'NewExpression' && init.callee.type === 'Identifier') {
          className = init.callee.name;
        }
      }
    }

    // Imported controller instance: import { controller } from './controller'
    if (!className && moduleGraph && astCache) {
      const modNode = moduleGraph.nodes.get(relFile);
      if (modNode) {
        const imp = modNode.imports.find((i) => i.localName === (objectNode as { name: string }).name);
        if (imp && imp.sourcePath) {
          const targetEntry = astCache.get(imp.sourcePath);
          if (targetEntry) {
            let targetProvenance = imp.sourcePath;
            if (filePathForProvenance.endsWith(relFile)) {
              const rootPrefix = filePathForProvenance.slice(0, filePathForProvenance.length - relFile.length);
              targetProvenance = rootPrefix + imp.sourcePath;
            }

            let foundClassInTarget: Node | null = null;
            traverse(targetEntry.ast, {
              VariableDeclarator(p) {
                if (
                  p.node.id.type === 'Identifier' &&
                  p.node.id.name === (imp.importedName === '*' ? objectNode.name : imp.importedName) &&
                  p.node.init &&
                  p.node.init.type === 'NewExpression' &&
                  p.node.init.callee.type === 'Identifier'
                ) {
                  const targetClassName = p.node.init.callee.name;
                  foundClassInTarget = findClassDeclarationInAst(targetEntry.ast, targetClassName);
                  p.stop();
                }
              },
              ExportDefaultDeclaration(p) {
                if (imp.importedName === 'default') {
                  const decl = p.node.declaration;
                  if (decl.type === 'NewExpression' && decl.callee.type === 'Identifier') {
                    foundClassInTarget = findClassDeclarationInAst(targetEntry.ast, decl.callee.name);
                    p.stop();
                  }
                }
              },
            });

            if (foundClassInTarget) {
              return {
                classNode: foundClassInTarget,
                classAst: targetEntry.ast,
                classRelFile: imp.sourcePath,
                classFilePath: targetProvenance,
                classCode: targetEntry.code,
              };
            }
          }
        }
      }
    }
  }

  // Once className is identified, locate the class declaration
  if (className) {
    // Check local AST
    const localClass = findClassDeclarationInAst(ast, className);
    if (localClass) {
      return {
        classNode: localClass,
        classAst: ast,
        classRelFile: relFile,
        classFilePath: filePathForProvenance,
        classCode: code,
      };
    }

    // Check imports via moduleGraph and astCache
    if (moduleGraph && astCache) {
      const modNode = moduleGraph.nodes.get(relFile);
      if (modNode) {
        const imp = modNode.imports.find((i) => i.localName === className);
        if (imp && imp.sourcePath) {
          const targetEntry = astCache.get(imp.sourcePath);
          if (targetEntry) {
            let targetProvenance = imp.sourcePath;
            if (filePathForProvenance.endsWith(relFile)) {
              const rootPrefix = filePathForProvenance.slice(0, filePathForProvenance.length - relFile.length);
              targetProvenance = rootPrefix + imp.sourcePath;
            }
            const importedClass = findClassDeclarationInAst(
              targetEntry.ast,
              imp.importedName === '*' ? className : imp.importedName
            );
            if (importedClass) {
              return {
                classNode: importedClass,
                classAst: targetEntry.ast,
                classRelFile: imp.sourcePath,
                classFilePath: targetProvenance,
                classCode: targetEntry.code,
              };
            }
          }
        }
      }
    }
  }

  return null;
}

export function findHandler(
  candidate: Node | undefined,
  scope: Scope,
  ast: File,
  relFile: string,
  filePathForProvenance: string,
  code: string,
  moduleGraph?: ModuleGraph,
  astCache?: Map<string, { ast: File; code: string }>
): ResolvedHandler {
  if (!candidate) {
    return { resolved: false, handlerExprString: '<none>' };
  }

  // 1. Inline function expression / arrow function expression
  if (candidate.type === 'FunctionExpression' || candidate.type === 'ArrowFunctionExpression') {
    return {
      resolved: true,
      fnNode: candidate,
      fnAst: ast,
      handlerFile: relFile,
      handlerFilePathForProvenance: filePathForProvenance,
      handlerCode: code,
      line: candidate.loc?.start.line,
      column: candidate.loc?.start.column,
    };
  }

  // 2. Bound method or function call: controller.list.bind(controller)
  if (candidate.type === 'CallExpression') {
    const callee = candidate.callee;
    if (
      callee.type === 'MemberExpression' &&
      callee.property.type === 'Identifier' &&
      callee.property.name === 'bind'
    ) {
      return findHandler(
        callee.object,
        scope,
        ast,
        relFile,
        filePathForProvenance,
        code,
        moduleGraph,
        astCache
      );
    }

    // Dynamic DI container or function call: container.get(...) / di.resolve(...)
    const callStr =
      typeof candidate.start === 'number' && typeof candidate.end === 'number'
        ? code.slice(candidate.start, candidate.end)
        : 'dynamicHandler()';

    return {
      resolved: false,
      handlerExprString: callStr,
      reason: 'needs-runtime',
      line: candidate.loc?.start.line,
      column: candidate.loc?.start.column,
    };
  }

  // 3. MemberExpression: controller.list, new UserController().list, this.list
  if (candidate.type === 'MemberExpression') {
    const prop = candidate.property;
    const methodName =
      prop.type === 'Identifier'
        ? prop.name
        : prop.type === 'StringLiteral'
          ? prop.value
          : null;

    if (methodName) {
      const classRes = resolveClassForObject(
        candidate.object,
        scope,
        ast,
        relFile,
        filePathForProvenance,
        code,
        moduleGraph,
        astCache
      );

      if (classRes) {
        const methodRes = findMethodInClassNode(
          classRes.classNode,
          methodName,
          classRes.classAst,
          classRes.classRelFile,
          classRes.classFilePath,
          classRes.classCode
        );
        if (methodRes) {
          return methodRes;
        }
      }
    }
  }

  // 4. Identifier: local function or imported identifier
  if (candidate.type === 'Identifier') {
    const idName = candidate.name;

    // Check local binding in scope
    const binding = scope.getBinding(idName);
    if (binding) {
      if (binding.path.node.type === 'FunctionDeclaration') {
        return {
          resolved: true,
          fnNode: binding.path.node,
          fnAst: ast,
          handlerFile: relFile,
          handlerFilePathForProvenance: filePathForProvenance,
          handlerCode: code,
          line: binding.path.node.loc?.start.line,
          column: binding.path.node.loc?.start.column,
        };
      }
      if (binding.path.node.type === 'VariableDeclarator' && binding.path.node.init) {
        const init = binding.path.node.init;
        if (init.type === 'FunctionExpression' || init.type === 'ArrowFunctionExpression') {
          return {
            resolved: true,
            fnNode: init,
            fnAst: ast,
            handlerFile: relFile,
            handlerFilePathForProvenance: filePathForProvenance,
            handlerCode: code,
            line: init.loc?.start.line,
            column: init.loc?.start.column,
          };
        }
      }
    }

    // Check 1-hop import via moduleGraph and astCache
    if (moduleGraph && astCache) {
      const modNode = moduleGraph.nodes.get(relFile);
      if (modNode) {
        const imp = modNode.imports.find((i) => i.localName === idName);
        if (imp && imp.sourcePath && !imp.isExternal) {
          const targetEntry = astCache.get(imp.sourcePath);
          if (targetEntry) {
            let targetProvenance = imp.sourcePath;
            if (filePathForProvenance.endsWith(relFile)) {
              const rootPrefix = filePathForProvenance.slice(0, filePathForProvenance.length - relFile.length);
              targetProvenance = rootPrefix + imp.sourcePath;
            }

            let foundFn: Node | undefined;
            traverse(targetEntry.ast, {
              enter(p) {
                if (foundFn) return;

                // ESM: Named export
                if (p.node.type === 'ExportNamedDeclaration') {
                  if (p.node.declaration) {
                    if (
                      p.node.declaration.type === 'FunctionDeclaration' &&
                      p.node.declaration.id?.name === imp.importedName
                    ) {
                      foundFn = p.node.declaration;
                      p.stop();
                      return;
                    }
                    if (p.node.declaration.type === 'VariableDeclaration') {
                      for (const decl of p.node.declaration.declarations) {
                        if (
                          decl.id.type === 'Identifier' &&
                          decl.id.name === imp.importedName &&
                          decl.init &&
                          (decl.init.type === 'FunctionExpression' || decl.init.type === 'ArrowFunctionExpression')
                        ) {
                          foundFn = decl.init;
                          p.stop();
                          return;
                        }
                      }
                    }
                  }
                  if (p.node.specifiers) {
                    for (const spec of p.node.specifiers) {
                      if (spec.type === 'ExportSpecifier') {
                        const exportedName = spec.exported.type === 'Identifier' ? spec.exported.name : spec.exported.value;
                        if (exportedName === imp.importedName) {
                          const localBinding = p.scope.getBinding(spec.local.name);
                          if (localBinding) {
                            if (localBinding.path.node.type === 'FunctionDeclaration') {
                              foundFn = localBinding.path.node;
                              p.stop();
                              return;
                            }
                            if (
                              localBinding.path.node.type === 'VariableDeclarator' &&
                              localBinding.path.node.init &&
                              (localBinding.path.node.init.type === 'FunctionExpression' || localBinding.path.node.init.type === 'ArrowFunctionExpression')
                            ) {
                              foundFn = localBinding.path.node.init;
                              p.stop();
                              return;
                            }
                          }
                        }
                      }
                    }
                  }
                }

                // ESM: Default export
                if (imp.importedName === 'default' && p.node.type === 'ExportDefaultDeclaration') {
                  const decl = p.node.declaration;
                  if (decl.type === 'FunctionDeclaration' || decl.type === 'FunctionExpression' || decl.type === 'ArrowFunctionExpression') {
                    foundFn = decl;
                    p.stop();
                    return;
                  }
                  if (decl.type === 'Identifier') {
                    const b = p.scope.getBinding(decl.name);
                    if (b?.path.node.type === 'FunctionDeclaration') {
                      foundFn = b.path.node;
                      p.stop();
                      return;
                    }
                    if (
                      b?.path.node.type === 'VariableDeclarator' &&
                      b.path.node.init &&
                      (b.path.node.init.type === 'FunctionExpression' || b.path.node.init.type === 'ArrowFunctionExpression')
                    ) {
                      foundFn = b.path.node.init;
                      p.stop();
                      return;
                    }
                  }
                }

                // CJS: Assignment expressions
                if (p.node.type === 'AssignmentExpression') {
                  const left = p.node.left;
                  if (left.type === 'MemberExpression') {
                    if (
                      left.object.type === 'Identifier' &&
                      left.object.name === 'exports' &&
                      left.property.type === 'Identifier' &&
                      left.property.name === imp.importedName
                    ) {
                      if (p.node.right.type === 'FunctionExpression' || p.node.right.type === 'ArrowFunctionExpression') {
                        foundFn = p.node.right;
                        p.stop();
                        return;
                      }
                    }
                    if (
                      left.object.type === 'Identifier' &&
                      left.object.name === 'module' &&
                      left.property.type === 'Identifier' &&
                      left.property.name === 'exports'
                    ) {
                      if (imp.importedName === 'default') {
                        if (p.node.right.type === 'FunctionExpression' || p.node.right.type === 'ArrowFunctionExpression') {
                          foundFn = p.node.right;
                          p.stop();
                          return;
                        }
                      }
                      if (p.node.right.type === 'ObjectExpression') {
                        for (const prop of p.node.right.properties) {
                          if (prop.type === 'ObjectProperty') {
                            const propName = prop.key.type === 'Identifier' ? prop.key.name : prop.key.type === 'StringLiteral' ? prop.key.value : null;
                            if (propName === imp.importedName) {
                              if (prop.value.type === 'FunctionExpression' || prop.value.type === 'ArrowFunctionExpression') {
                                foundFn = prop.value;
                                p.stop();
                                return;
                              }
                              if (prop.value.type === 'Identifier') {
                                const b = p.scope.getBinding(prop.value.name);
                                if (b?.path.node.type === 'FunctionDeclaration') {
                                  foundFn = b.path.node;
                                  p.stop();
                                  return;
                                }
                                if (
                                  b?.path.node.type === 'VariableDeclarator' &&
                                  b.path.node.init &&
                                  (b.path.node.init.type === 'FunctionExpression' || b.path.node.init.type === 'ArrowFunctionExpression')
                                ) {
                                  foundFn = b.path.node.init;
                                  p.stop();
                                  return;
                                }
                              }
                            }
                          }
                        }
                      }
                    }
                  }
                }
              },
            });

            if (foundFn) {
              return {
                resolved: true,
                fnNode: foundFn,
                fnAst: targetEntry.ast,
                handlerFile: imp.sourcePath,
                handlerFilePathForProvenance: targetProvenance,
                handlerCode: targetEntry.code,
                line: foundFn.loc?.start.line,
                column: foundFn.loc?.start.column,
              };
            }
          }
        }
      }
    }
  }

  // Anything else is unresolvable
  const handlerExprString =
    typeof candidate.start === 'number' && typeof candidate.end === 'number'
      ? code.slice(candidate.start, candidate.end)
      : candidate.type === 'Identifier'
        ? candidate.name
        : 'handler';

  return {
    resolved: false,
    handlerExprString,
    reason: 'needs-runtime',
    line: candidate.loc?.start.line,
    column: candidate.loc?.start.column,
  };
}
