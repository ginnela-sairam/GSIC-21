/**
 * ============================================================================
 *  GSIC-21 · VS Code Extension Entry Point (`editors/vscode/gscript/src/extension.ts`)
 * ============================================================================
 */

import {
  computeDiagnostics,
  computeHover,
  computeDefinition,
  executeLspCommand,
  detectDocumentKind,
} from "./lsp-server";

export {
  computeDiagnostics,
  computeHover,
  computeDefinition,
  executeLspCommand,
  detectDocumentKind,
};
