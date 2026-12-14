import path from 'node:path';
import { promises as fs } from 'node:fs';
import {
  exportPostman,
  exportHttp,
  exportOpenApi,
  type ExportFormat,
} from '@mantis/core';
import { resolveSafeOutputPath } from '@mantis/runner';
import { MIXED_FRAMEWORK_MESSAGE, NO_FRAMEWORK_MESSAGE, scanProjectWithAdapter } from '../framework.js';

export interface ExportCliOptions {
  format?: string;
  out?: string;
  baseUrl?: string;
  title?: string;
}

const SUPPORTED_FORMATS: ExportFormat[] = ['postman', 'http', 'openapi'];

/**
 * Executes the `mantis export [path] --format <postman|http|openapi>` command.
 * Purely static analysis: sends zero network requests.
 * Exits with:
 * - 0 on successful export
 * - 2 on invalid format, path, or framework detection failure
 * - 3 on unexpected internal error
 */
export async function exportCommand(
  targetDir: string = '.',
  options: ExportCliOptions = {}
): Promise<number> {
  if (!options.format) {
    console.error('Error: Missing required option --format <postman|http|openapi>');
    return 2;
  }

  const formatLower = options.format.toLowerCase() as ExportFormat;
  if (!SUPPORTED_FORMATS.includes(formatLower)) {
    console.error(
      `Error: Invalid export format "${options.format}". Supported formats: ${SUPPORTED_FORMATS.join(', ')}`
    );
    return 2;
  }

  let safeOutPath: string | undefined;
  if (options.out) {
    try {
      safeOutPath = resolveSafeOutputPath(options.out);
    } catch (err) {
      console.error(`Safety Error: ${(err as Error).message}`);
      return 2;
    }
  }

  const resolvedPath = path.resolve(targetDir);

  // 1. Verify directory exists and Express framework is detected
  try {
    const stat = await fs.stat(resolvedPath);
    if (!stat.isDirectory()) {
      console.error(`Error: Path "${targetDir}" is not a directory.`);
      return 2;
    }
  } catch {
    console.error(`Error: Target directory "${targetDir}" does not exist.`);
    return 2;
  }

  // 2. Perform static analysis
  try {
    const model = await scanProjectWithAdapter(resolvedPath);

    let output = '';
    if (formatLower === 'postman') {
      const doc = exportPostman(model, {
        baseUrl: options.baseUrl,
        title: options.title,
      });
      output = JSON.stringify(doc, null, 2);
    } else if (formatLower === 'http') {
      output = exportHttp(model, {
        baseUrl: options.baseUrl,
        title: options.title,
      });
    } else if (formatLower === 'openapi') {
      const doc = exportOpenApi(model, {
        title: options.title,
        ...(options.baseUrl ? { servers: [{ url: options.baseUrl }] } : {}),
      });
      output = JSON.stringify(doc, null, 2);
    }

    if (safeOutPath) {
      await fs.writeFile(safeOutPath, output, 'utf-8');
      console.log(`Exported ${formatLower} successfully written to ${options.out}`);
    } else {
      console.log(output);
    }

    return 0;
  } catch (err) {
    const message = (err as Error).message;
    console.error(`Error scanning codebase: ${message}`);
    return message === NO_FRAMEWORK_MESSAGE || message === MIXED_FRAMEWORK_MESSAGE ? 2 : 3;
  }
}
