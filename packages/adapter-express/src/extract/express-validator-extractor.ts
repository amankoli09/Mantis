import type {
  Node,
  Expression,
  CallExpression,
  ObjectExpression,
  RegExpLiteral,
} from '@babel/types';
import type { ExtractedZodSchema, ExtractedZodField } from './zod-extractor.js';

interface MethodCall {
  name: string;
  args: Node[];
  line: number;
}

interface BaseValidatorCall {
  fnName: string;
  fieldName: string;
  line: number;
}

/**
 * Unwraps an express-validator call chain:
 * e.g. body('email').isEmail().normalizeEmail()
 * returns the base call (body('email')) and the list of chained method calls.
 */
function unwrapExpressValidatorChain(expr: Expression): {
  base: BaseValidatorCall | null;
  methodChain: MethodCall[];
} {
  let curr: Expression = expr;
  const methodChain: MethodCall[] = [];

  while (curr.type === 'CallExpression') {
    const call = curr as CallExpression;
    if (call.callee.type === 'MemberExpression') {
      const prop = call.callee.property;
      const propName = prop.type === 'Identifier' ? prop.name : prop.type === 'StringLiteral' ? prop.value : null;
      if (propName) {
        methodChain.unshift({
          name: propName,
          args: call.arguments,
          line: call.loc?.start.line ?? 1,
        });
        curr = call.callee.object as Expression;
        continue;
      }
    } else if (call.callee.type === 'Identifier') {
      // Reached base call: body('field'), param('field'), query('field'), header('field'), check('field')
      const fnName = call.callee.name;
      const firstArg = call.arguments[0];
      const fieldName =
        firstArg && firstArg.type === 'StringLiteral'
          ? firstArg.value
          : firstArg && firstArg.type === 'Identifier'
            ? firstArg.name
            : null;

      if (fieldName && /^(body|param|params|query|header|headers|check)$/.test(fnName)) {
        return {
          base: {
            fnName,
            fieldName,
            line: call.loc?.start.line ?? 1,
          },
          methodChain,
        };
      }
      break;
    }
    break;
  }

  return { base: null, methodChain };
}

/**
 * Parses an express-validator chain into an ExtractedZodField and target location.
 */
function parseExpressValidatorChain(expr: Expression): {
  target: 'body' | 'query' | 'path' | 'header';
  field: ExtractedZodField;
} | null {
  const { base, methodChain } = unwrapExpressValidatorChain(expr);
  if (!base) return null;

  let target: 'body' | 'query' | 'path' | 'header' = 'body';
  if (base.fnName === 'param' || base.fnName === 'params') target = 'path';
  else if (base.fnName === 'query') target = 'query';
  else if (base.fnName === 'header' || base.fnName === 'headers') target = 'header';
  else target = 'body';

  let type = 'string'; // Default string in express-validator
  let required = true; // Required by default in express-validator unless .optional()
  const schema: Record<string, unknown> = {};

  for (const method of methodChain) {
    switch (method.name) {
      case 'optional':
        required = false;
        break;
      case 'notEmpty':
      case 'exists':
        required = true;
        schema.minLength = 1;
        break;
      case 'isEmail':
        type = 'string';
        schema.type = 'string';
        schema.format = 'email';
        break;
      case 'isUUID':
        type = 'string';
        schema.type = 'string';
        schema.format = 'uuid';
        break;
      case 'isBoolean':
        type = 'boolean';
        schema.type = 'boolean';
        break;
      case 'isInt': {
        type = 'integer';
        schema.type = 'integer';
        const opts = method.args[0];
        if (opts && opts.type === 'ObjectExpression') {
          for (const p of (opts as ObjectExpression).properties) {
            if (p.type === 'ObjectProperty' && p.key.type === 'Identifier') {
              if (p.key.name === 'min' && p.value.type === 'NumericLiteral') {
                schema.minimum = p.value.value;
              } else if (p.key.name === 'max' && p.value.type === 'NumericLiteral') {
                schema.maximum = p.value.value;
              }
            }
          }
        }
        break;
      }
      case 'isFloat':
      case 'isNumeric': {
        type = 'number';
        schema.type = 'number';
        const opts = method.args[0];
        if (opts && opts.type === 'ObjectExpression') {
          for (const p of (opts as ObjectExpression).properties) {
            if (p.type === 'ObjectProperty' && p.key.type === 'Identifier') {
              if (p.key.name === 'min' && p.value.type === 'NumericLiteral') {
                schema.minimum = p.value.value;
              } else if (p.key.name === 'max' && p.value.type === 'NumericLiteral') {
                schema.maximum = p.value.value;
              }
            }
          }
        }
        break;
      }
      case 'isString':
        type = 'string';
        schema.type = 'string';
        break;
      case 'isLength': {
        const opts = method.args[0];
        if (opts && opts.type === 'ObjectExpression') {
          for (const p of (opts as ObjectExpression).properties) {
            if (p.type === 'ObjectProperty' && p.key.type === 'Identifier') {
              if (p.key.name === 'min' && p.value.type === 'NumericLiteral') {
                schema.minLength = p.value.value;
              } else if (p.key.name === 'max' && p.value.type === 'NumericLiteral') {
                schema.maxLength = p.value.value;
              }
            }
          }
        }
        break;
      }
      case 'isIn': {
        const firstArg = method.args[0];
        if (firstArg && firstArg.type === 'ArrayExpression') {
          const enumValues: unknown[] = [];
          for (const elem of firstArg.elements) {
            if (elem && elem.type === 'StringLiteral') enumValues.push(elem.value);
            else if (elem && elem.type === 'NumericLiteral') enumValues.push(elem.value);
          }
          if (enumValues.length > 0) {
            schema.enum = enumValues;
          }
        }
        break;
      }
      case 'matches': {
        const firstArg = method.args[0];
        if (firstArg && firstArg.type === 'RegExpLiteral') {
          schema.pattern = (firstArg as RegExpLiteral).pattern;
        } else if (firstArg && firstArg.type === 'StringLiteral') {
          schema.pattern = firstArg.value;
        }
        break;
      }
      case 'custom':
        type = 'unknown';
        schema['x-unsupported-reason'] = 'custom-validator';
        break;
    }
  }

  if (!schema.type && type !== 'unknown') {
    schema.type = type;
  }

  return {
    target,
    field: {
      name: base.fieldName,
      type,
      required,
      schema,
      line: base.line,
    },
  };
}

/**
 * Extracts express-validator schemas from route middleware arguments (array or individual call expressions).
 */
export function extractExpressValidatorFromMiddlewares(
  middlewareNodes: Node[],
  filePathForProvenance: string
): ExtractedZodSchema[] {
  const fieldsByTarget = new Map<'body' | 'query' | 'path' | 'header', ExtractedZodField[]>();

  function processNode(node: Node) {
    if (node.type === 'ArrayExpression') {
      for (const elem of node.elements) {
        if (elem && elem.type !== 'SpreadElement') {
          processNode(elem as Node);
        }
      }
      return;
    }

    if (node.type === 'CallExpression') {
      const parsed = parseExpressValidatorChain(node as Expression);
      if (parsed) {
        const list = fieldsByTarget.get(parsed.target) ?? [];
        list.push(parsed.field);
        fieldsByTarget.set(parsed.target, list);
      }
    }
  }

  for (const node of middlewareNodes) {
    processNode(node);
  }

  const result: ExtractedZodSchema[] = [];

  for (const [target, fields] of fieldsByTarget.entries()) {
    const properties: Record<string, unknown> = {};
    const requiredFields: string[] = [];

    for (const f of fields) {
      properties[f.name] = f.schema;
      if (f.required) {
        requiredFields.push(f.name);
      }
    }

    const objectSchema: Record<string, unknown> = {
      type: 'object',
      properties,
      ...(requiredFields.length > 0 ? { required: requiredFields } : {}),
    };

    result.push({
      target: target === 'header' ? 'body' : target,
      fields,
      objectSchema,
      schemaFilePath: filePathForProvenance,
      schemaLine: fields[0]?.line ?? 1,
    });
  }

  return result;
}
