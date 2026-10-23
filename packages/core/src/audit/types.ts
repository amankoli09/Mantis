export type AuditClassification =
  | 'review-first'
  | 'no-auth-evidence'
  | 'intended-public'
  | 'with-auth-evidence';

export type OrderingPitfall =
  | 'before-middleware'
  | 'sibling-router-without-auth';

export interface AuditedEndpoint {
  id: string;
  method: string;
  path: string;
  effect: 'read' | 'write' | 'destructive' | 'unknown';
  provenance: {
    filePath: string;
    line: number;
    column?: number;
  };
  classification: AuditClassification;
  status: 'no evidence found' | 'auth evidence found';
  authType?: string;
  authEvidence?: {
    filePath: string;
    line: number;
    signal?: string;
  };
  publicReason?: string;
  pitfall?: OrderingPitfall;
  pitfallDetails?: string;
}

export interface AuditSummary {
  total: number;
  withAuthEvidence: number;
  noAuthEvidenceFound: number;
  reviewFirst: number;
  intendedPublic: number;
  otherNoEvidence: number;
}

export interface AuditReport {
  summary: AuditSummary;
  reviewFirst: AuditedEndpoint[];
  noAuthEvidence: AuditedEndpoint[];
  intendedPublic: AuditedEndpoint[];
  withAuthEvidence: AuditedEndpoint[];
}
