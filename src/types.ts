/**
 * AST SQL Dialect Intelligent Translator App Types
 */

export type Dialect = 'mysql' | 'mysql57' | 'oracle' | 'sqlserver' | 'sqlserver2008' | 'dm';

export interface SqlExample {
  id: string;
  name: string;
  description: string;
  sql: string;
  source: Dialect;
}

export interface ConversionRequest {
  sql: string;
  source: 'auto' | Dialect;
  target: Dialect;
}

export interface ConversionResponse {
  success: boolean;
  convertedSql: string;
  detectedSource: Dialect;
  remarks: string[];
  syntaxCheckPassed: boolean;
  error?: string;
}

export interface SqlHistoryItem {
  id: string;
  timestamp: string;
  type: 'import' | 'convert' | 'manual';
  fileName?: string;
  sourceSql: string;
  convertedSql?: string;
  sourceDialect: 'auto' | Dialect;
  detectedDialect?: Dialect;
  targetDialect: Dialect;
  remarks: string[];
  syntaxCheckPassed: boolean;
}

