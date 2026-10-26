import path from 'node:path';
import { promises as fs } from 'node:fs';
import { validateModel, diffModels, type ApiModel, type Report } from '@mantis/core';
import { reportToGitHub } from '../ci/action-reporter.js';

export interface ActionReportCliOptions {
  diff?: string; // Path to diff JSON
  baseModel?: string; // Path to base model JSON
  headModel?: string; // Path to head model JSON
  baseRef?: string;
  headRef?: string;
  testReport?: string; // Path to test report JSON
  comment?: boolean;
  annotations?: boolean;
  annotationCap?: number;
  rootPrefix?: string;
  sarif?: string;
  githubToken?: string;
  repository?: string;
  issueNumber?: number;
  isFork?: boolean;
  stepSummary?: string;
}

/**
 * CLI command `mantis ci-report` for internal use by the GitHub composite action.
 * Reads diff or base/head models, formats annotations & comment, and sends them to GitHub.
 */
export async function actionReportCommand(options: ActionReportCliOptions): Promise<number> {
  try {
    let diffObj;

    if (options.diff) {
      const raw = await fs.readFile(path.resolve(options.diff), 'utf-8');
      diffObj = JSON.parse(raw);
    } else if (options.baseModel && options.headModel) {
      const [rawBase, rawHead] = await Promise.all([
        fs.readFile(path.resolve(options.baseModel), 'utf-8'),
        fs.readFile(path.resolve(options.headModel), 'utf-8'),
      ]);
      const baseParsed = JSON.parse(rawBase);
      const headParsed = JSON.parse(rawHead);

      const valBase = validateModel(baseParsed);
      const valHead = validateModel(headParsed);

      if (!valBase.success || !valHead.success) {
        console.error('Error: Provided baseModel or headModel is not a valid Mantis ApiModel.');
        return 2;
      }

      diffObj = diffModels(valBase.data as ApiModel, valHead.data as ApiModel);
    } else {
      console.error('Error: Either --diff or both --base-model and --head-model must be specified.');
      return 2;
    }

    let reportObj: Report | undefined;
    if (options.testReport) {
      try {
        const rawReport = await fs.readFile(path.resolve(options.testReport), 'utf-8');
        reportObj = JSON.parse(rawReport) as Report;
      } catch {
        // Optional report file not found or invalid
      }
    }

    const summaryFilePath = options.stepSummary || process.env.GITHUB_STEP_SUMMARY;

    if (options.sarif) {
      const { formatSarifReport } = await import('../ci/github.js');
      const sarifData = formatSarifReport(diffObj, options.rootPrefix);
      const sarifOut = path.resolve(options.sarif);
      await fs.mkdir(path.dirname(sarifOut), { recursive: true });
      await fs.writeFile(sarifOut, JSON.stringify(sarifData, null, 2), 'utf-8');
    }

    await reportToGitHub(
      {
        diff: diffObj,
        baseRef: options.baseRef || 'base',
        headRef: options.headRef || 'head',
        report: reportObj,
        enableComment: options.comment !== false,
        enableAnnotations: options.annotations !== false,
        annotationCap: options.annotationCap,
        rootPrefix: options.rootPrefix,
        githubToken: options.githubToken || process.env.GITHUB_TOKEN,
        repository: options.repository || process.env.GITHUB_REPOSITORY,
        issueNumber: options.issueNumber,
        isFork: options.isFork,
        apiUrl: process.env.GITHUB_API_URL,
      },
      async (markdownText) => {
        if (summaryFilePath) {
          try {
            await fs.appendFile(summaryFilePath, `\n${markdownText}\n`, 'utf-8');
          } catch (err) {
            console.error(`Warning: Failed to write to GITHUB_STEP_SUMMARY: ${(err as Error).message}`);
          }
        }
      }
    );

    return 0;
  } catch (err) {
    console.error(`Internal Error in ci-report: ${(err as Error).message}`);
    return 3;
  }
}
