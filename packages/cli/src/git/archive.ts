import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import path from 'node:path';
import { promises as fs } from 'node:fs';
import os from 'node:os';

const execFileAsync = promisify(execFile);

export interface GitCheckResult {
  hasGit: boolean;
  version?: string;
  error?: string;
}

/**
 * Checks if the git executable is installed and available in PATH.
 */
export async function checkGitInstalled(): Promise<GitCheckResult> {
  try {
    const { stdout } = await execFileAsync('git', ['--version']);
    return { hasGit: true, version: stdout.trim() };
  } catch (err) {
    return {
      hasGit: false,
      error: `Git is not installed or not available in PATH: ${(err as Error).message}`,
    };
  }
}

/**
 * Validates whether a directory is inside a Git work tree.
 */
export async function isGitRepository(cwd: string): Promise<boolean> {
  try {
    const { stdout } = await execFileAsync('git', ['rev-parse', '--is-inside-work-tree'], {
      cwd,
    });
    return stdout.trim() === 'true';
  } catch {
    return false;
  }
}

/**
 * Checks if repository is a shallow clone.
 */
export async function isShallowRepository(cwd: string): Promise<boolean> {
  try {
    const { stdout } = await execFileAsync(
      'git',
      ['rev-parse', '--is-shallow-repository'],
      { cwd }
    );
    return stdout.trim() === 'true';
  } catch {
    return false;
  }
}

/**
 * Verifies if a Git reference exists.
 */
export async function verifyGitRef(cwd: string, ref: string): Promise<string> {
  // Use rev-parse --verify --quiet with ref^{commit} to confirm commit ref exists
  try {
    const { stdout } = await execFileAsync(
      'git',
      ['rev-parse', '--verify', `${ref}^{commit}`],
      { cwd }
    );
    return stdout.trim();
  } catch {
    throw new Error(`Unknown or invalid Git ref: "${ref}".`);
  }
}

/**
 * Checks if the working tree has uncommitted tracked/untracked changes.
 */
export async function getWorkingTreeStatus(cwd: string): Promise<{
  isDirty: boolean;
  summary: string;
}> {
  try {
    const { stdout } = await execFileAsync('git', ['status', '--porcelain'], { cwd });
    const trimmed = stdout.trim();
    return {
      isDirty: trimmed.length > 0,
      summary: trimmed,
    };
  } catch {
    return { isDirty: false, summary: '' };
  }
}

/**
 * Safely extracts a committed Git ref into a temporary directory using `git archive`.
 *
 * Guarantees:
 * - Direct execFile invocation without shell interpolation (no shell injection).
 * - The user's working tree, index, HEAD, and repository config are never touched.
 * - Extracts into an isolated temporary folder under os.tmpdir().
 * - Returns a cleanup callback that safely removes the temporary folder.
 */
export async function materializeGitRef(
  cwd: string,
  ref: string,
  subpath?: string
): Promise<{
  tempDir: string;
  extractedPath: string;
  cleanup: () => Promise<void>;
}> {
  const rawTempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'mantis-git-ref-'));
  const tempDir = await fs.realpath(rawTempDir);

  const cleanup = async () => {
    try {
      await fs.rm(tempDir, { recursive: true, force: true });
    } catch {
      // Best-effort cleanup
    }
  };

  try {
    // 1. Validate ref exists
    await verifyGitRef(cwd, ref);

    // 2. Generate tar archive stream from git archive
    // We execute git archive with execFile and stream/buffer output
    const gitArgs = ['archive', '--format=tar', ref];
    if (subpath && subpath !== '.' && subpath !== '') {
      gitArgs.push(subpath);
    }

    const { stdout: tarBuffer } = await execFileAsync('git', gitArgs, {
      cwd,
      encoding: 'buffer',
      maxBuffer: 100 * 1024 * 1024, // 100MB max buffer for archive
    });

    // 3. Extract tar buffer using tar command via execFile
    // tar -x -C <tempDir>
    const tarProcess = execFile('tar', ['-x', '-C', tempDir]);

    await new Promise<void>((resolve, reject) => {
      tarProcess.on('error', reject);
      tarProcess.stdin?.on('error', (err: NodeJS.ErrnoException) => {
        if (err.code !== 'EPIPE') {
          reject(err);
        }
      });
      tarProcess.on('close', (code) => {
        if (code === 0) resolve();
        else reject(new Error(`tar extraction failed with exit code ${code}`));
      });

      if (tarProcess.stdin) {
        tarProcess.stdin.end(tarBuffer);
      } else {
        reject(new Error('Unable to write to tar stdin'));
      }
    });

    const extractedPath = subpath && subpath !== '.' ? path.join(tempDir, subpath) : tempDir;

    return {
      tempDir,
      extractedPath,
      cleanup,
    };
  } catch (err) {
    await cleanup();
    throw err;
  }
}
