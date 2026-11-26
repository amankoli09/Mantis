import type { ParamDefinition } from '@mantis/core';
import type { PythonClass, PythonFunction, PythonParam, PythonParsedFile } from './python-parser.js';
import { pythonTypeToJsonType } from './pydantic.js';

export interface ResolvedDependency {
  name: string;
  contributedParams: ParamDefinition[];
  childDependencies: string[];
}

export class DependencyResolver {
  private functions = new Map<string, { fn: PythonFunction; file: PythonParsedFile }>();
  private classes = new Map<string, { cls: PythonClass; file: PythonParsedFile }>();

  registerFile(file: PythonParsedFile): void {
    for (const [name, fn] of file.functions) {
      this.functions.set(name, { fn, file });
    }
    for (const [name, cls] of file.classes) {
      this.classes.set(name, { cls, file });
    }
  }

  resolveDependencies(
    depNames: string[],
    displayFile: string,
    depth = 0,
    visited = new Set<string>(),
  ): { allDeps: string[]; params: ParamDefinition[]; hasCycle: boolean } {
    if (depth > 10) return { allDeps: [], params: [], hasCycle: false };

    const allDeps: string[] = [];
    const params: ParamDefinition[] = [];
    let hasCycle = false;

    for (const depName of depNames) {
      if (visited.has(depName)) {
        hasCycle = true;
        continue;
      }
      visited.add(depName);
      allDeps.push(depName);

      // Check if dep is a function
      const fnEntry = this.functions.get(depName);
      if (fnEntry) {
        const nextDeps: string[] = [];
        for (const p of fnEntry.fn.params) {
          if (p.name === 'self' || p.name === 'request' || p.name === 'response' || p.name === 'background_tasks') continue;
          if (p.marker?.kind === 'Depends' || p.marker?.kind === 'Security') {
            const childDep = p.marker.depTarget ?? p.typeAnnotation;
            if (childDep) nextDeps.push(childDep);
          } else {
            // Contributes input param
            params.push(this.paramFromPythonParam(p, fnEntry.file.filePath));
          }
        }
        if (nextDeps.length) {
          const childRes = this.resolveDependencies(nextDeps, displayFile, depth + 1, new Set(visited));
          allDeps.push(...childRes.allDeps);
          params.push(...childRes.params);
          if (childRes.hasCycle) hasCycle = true;
        }
        continue;
      }

      // Check if dep is a class
      const clsEntry = this.classes.get(depName);
      if (clsEntry) {
        const initMethod = clsEntry.cls.methods.find((m) => m.name === '__init__');
        if (initMethod) {
          const nextDeps: string[] = [];
          for (const p of initMethod.params) {
            if (p.name === 'self' || p.name === 'request' || p.name === 'response' || p.name === 'background_tasks') continue;
            if (p.marker?.kind === 'Depends' || p.marker?.kind === 'Security') {
              const childDep = p.marker.depTarget ?? p.typeAnnotation;
              if (childDep) nextDeps.push(childDep);
            } else {
              params.push(this.paramFromPythonParam(p, clsEntry.file.filePath));
            }
          }
          if (nextDeps.length) {
            const childRes = this.resolveDependencies(nextDeps, displayFile, depth + 1, new Set(visited));
            allDeps.push(...childRes.allDeps);
            params.push(...childRes.params);
            if (childRes.hasCycle) hasCycle = true;
          }
        }
      }
    }

    return { allDeps: [...new Set(allDeps)], params, hasCycle };
  }

  private paramFromPythonParam(p: PythonParam, filePath: string): ParamDefinition {
    let location: ParamDefinition['in'] = 'query';
    if (p.marker?.kind === 'Header') location = 'header';
    else if (p.marker?.kind === 'Cookie') location = 'query'; // core schema ParamLocation is 'path' | 'query' | 'header' | 'body'
    else if (p.marker?.kind === 'Path') location = 'path';
    else if (p.marker?.kind === 'Body' || p.marker?.kind === 'Form' || p.marker?.kind === 'File') location = 'body';

    let wireName = p.name;
    if (location === 'header' && p.marker?.convertUnderscores !== false) {
      wireName = p.name.replace(/_/g, '-');
    }
    if (p.marker?.alias) {
      wireName = p.marker.alias;
    }

    const required = p.isEllipsis || (!p.hasDefault && p.defaultValue === undefined);
    const typeInfo = pythonTypeToJsonType(p.typeAnnotation);

    return {
      name: wireName,
      in: location,
      required,
      type: p.typeAnnotation?.replace(/\s*=.*$/, '').trim() ?? 'string',
      ...(p.marker?.constraints ? { schema: { type: typeInfo.type, ...p.marker.constraints } } : {}),
      provenance: {
        kind: 'inferred',
        filePath,
        line: 0,
        column: 0,
      },
    };
  }
}
