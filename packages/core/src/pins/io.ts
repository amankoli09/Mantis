import fs from 'node:fs/promises';
import path from 'node:path';
import type { RegressionPin } from './types.js';
import { InputFileTooLargeError, readBoundedFile } from '../bounded-file.js';
import { PIN_FILE_BYTES } from '../input-limits.js';
import { assertBoundedInput, InputBoundsError } from '../input-bounds.js';

/**
 * Deterministically sorts object keys recursively for byte-stable JSON serialization.
 */
function sortObjectKeys(obj: unknown): unknown {
  if (obj === null || typeof obj !== 'object') {
    return obj;
  }
  if (Array.isArray(obj)) {
    return obj.map(sortObjectKeys);
  }
  const sorted: Record<string, unknown> = {};
  const keys = Object.keys(obj as Record<string, unknown>).sort();
  for (const key of keys) {
    sorted[key] = sortObjectKeys((obj as Record<string, unknown>)[key]);
  }
  return sorted;
}

/**
 * Serializes a RegressionPin into a byte-stable JSON string with LF line endings.
 */
export function serializeDeterministicPin(pin: RegressionPin): string {
  const sortedPin = sortObjectKeys(pin);
  return `${JSON.stringify(sortedPin, null, 2)}\n`;
}

/**
 * Gets the default pins directory for a project (.mantis/pins).
 */
export function getPinsDirectory(projectDir: string): string {
  return path.join(projectDir, '.mantis', 'pins');
}

/**
 * Saves a RegressionPin to .mantis/pins/<fingerprint>.json deterministically.
 */
export function savePin(projectDir: string, pin: RegressionPin): Promise<string> {
  const pinsDir = getPinsDirectory(projectDir);
  const pinPath = path.join(pinsDir, `${pin.fingerprint}.json`);
  const content = serializeDeterministicPin(pin);

  return fs.mkdir(pinsDir, { recursive: true }).then(() => {
    return fs.writeFile(pinPath, content, 'utf-8').then(() => pinPath);
  });
}

/**
 * Loads a single RegressionPin from a JSON file.
 */
export async function loadPin(filePath: string): Promise<RegressionPin | null> {
  try {
    const raw = await readBoundedFile(filePath, 'pin', PIN_FILE_BYTES);
    const parsed = JSON.parse(raw);
    assertBoundedInput(parsed);
    if (parsed && parsed.version === 1 && typeof parsed.fingerprint === 'string') {
      return parsed as RegressionPin;
    }
    return null;
  } catch (error) {
    if (error instanceof InputFileTooLargeError || error instanceof InputBoundsError) throw error;
    return null;
  }
}

/**
 * Loads all active RegressionPins from .mantis/pins/.
 * Returns pins sorted deterministically by fingerprint.
 */
export async function loadAllPins(projectDir: string): Promise<RegressionPin[]> {
  const pinsDir = getPinsDirectory(projectDir);
  let files: string[] = [];
  try {
    files = await fs.readdir(pinsDir);
  } catch {
    return [];
  }

  const jsonFiles = files.filter((f) => f.endsWith('.json')).sort();
  const pins: RegressionPin[] = [];

  for (const file of jsonFiles) {
    const fullPath = path.join(pinsDir, file);
    const pin = await loadPin(fullPath);
    if (pin) {
      pins.push(pin);
    }
  }

  return pins;
}

/**
 * Deletes a pin by its fingerprint or filename prefix.
 */
export async function deletePin(projectDir: string, fingerprintOrPrefix: string): Promise<boolean> {
  const pinsDir = getPinsDirectory(projectDir);
  let files: string[] = [];
  try {
    files = await fs.readdir(pinsDir);
  } catch {
    return false;
  }

  const match = files.find(
    (f) => f === `${fingerprintOrPrefix}.json` || f.startsWith(fingerprintOrPrefix),
  );

  if (!match) return false;

  await fs.unlink(path.join(pinsDir, match));
  return true;
}

/**
 * Prunes all pins whose lastKnownState is 'fixed'.
 * Returns the fingerprints of the pruned pins.
 */
export async function pruneFixedPins(projectDir: string): Promise<string[]> {
  const pins = await loadAllPins(projectDir);
  const prunedFingerprints: string[] = [];

  for (const pin of pins) {
    if (pin.lastKnownState === 'fixed') {
      await deletePin(projectDir, pin.fingerprint);
      prunedFingerprints.push(pin.fingerprint);
    }
  }

  return prunedFingerprints;
}
