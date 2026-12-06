import type { HttpMethod } from '@mantis/core';
import type { ParsedSource, ParseDiagnostic, SyntaxNode } from '@mantis/parser-wasm';

export interface GoField {
  name: string;
  type: string;
  isPointer: boolean;
  isSlice: boolean;
  isMap: boolean;
  tags: Map<string, string>;
  rawTag?: string;
  line: number;
}

export interface GoStruct {
  name: string;
  fields: GoField[];
  embedded: string[];
  file: string;
  line: number;
}

export interface GoReceiver {
  typeName: string;
  isPointer: boolean;
  varName: string;
}

export interface GoParam {
  name: string;
  type: string;
}

export interface GoFunc {
  name: string;
  receiver?: GoReceiver;
  params: GoParam[];
  bodyText: string;
  bodyNode?: SyntaxNode;
  file: string;
  line: number;
  startLine: number;
  endLine: number;
  checkedMethods: HttpMethod[];
}

export interface GoCall {
  receiver?: string;
  method: string;
  args: SyntaxNode[];
  argTexts: string[];
  file: string;
  line: number;
  column: number;
  rawText: string;
  node: SyntaxNode;
  chainParent?: GoCall;
}

export interface GoVarAssignment {
  name: string;
  valueExpr: string;
  callReceiver?: string;
  callMethod?: string;
  callArgs?: string[];
  line: number;
}

export interface GoFile {
  filePath: string;
  displayPath: string;
  source: string;
  lines: string[];
  ast: ParsedSource;
  errors: ParseDiagnostic[];
  imports: Map<string, string>; // alias / package name -> import path
  structs: Map<string, GoStruct>;
  functions: Map<string, GoFunc>;
  methods: Map<string, GoFunc>; // `${receiverType}.${methodName}`
  calls: GoCall[];
  assignments: GoVarAssignment[];
}
