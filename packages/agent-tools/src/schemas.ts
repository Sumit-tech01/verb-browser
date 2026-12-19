import { z } from 'zod';
import type { AgentToolName } from '@verb/shared-types';

export const NavigateArgsSchema = z.object({ url: z.string().min(1).max(2048) }).strict();
export const SearchArgsSchema = z.object({ query: z.string().min(1).max(300) }).strict();
export const ObservePageArgsSchema = z.object({ tabId: z.string().min(1).max(64).optional() }).strict();
export const ListTabsArgsSchema = z.object({}).strict();
export const OpenTabArgsSchema = z
  .object({ url: z.string().min(1).max(2048), activate: z.boolean().optional() })
  .strict();
export const CloseTabArgsSchema = z.object({ tabId: z.string().min(1).max(64) }).strict();
export const SwitchTabArgsSchema = z.object({ tabId: z.string().min(1).max(64) }).strict();
export const ClickElementArgsSchema = z.object({ refId: z.string().min(1).max(32) }).strict();
export const TypeTextArgsSchema = z
  .object({ refId: z.string().min(1).max(32), text: z.string().max(2000) })
  .strict();
export const ScrollPageArgsSchema = z
  .object({
    direction: z.enum(['down', 'up', 'top', 'bottom']).default('down'),
    amountPx: z.number().int().min(50).max(3000).default(420),
  })
  .strict();
export const ExtractTextArgsSchema = z
  .object({ maxChars: z.number().int().min(100).max(16_000).optional() })
  .strict();
export const ExtractLinksArgsSchema = z
  .object({ filterText: z.string().max(120).optional() })
  .strict();
export const WaitForConditionArgsSchema = z
  .object({
    kind: z.enum(['navigation_idle', 'text_present', 'element_present']),
    value: z.string().max(240).optional(),
    timeoutMs: z.number().int().min(100).max(10_000).default(3_000),
  })
  .strict();
export const VerifyConditionArgsSchema = z
  .object({
    kind: z.enum(['url_contains', 'title_contains', 'text_present', 'element_present']),
    expected: z.string().min(1).max(400),
  })
  .strict();
export const RequestApprovalArgsSchema = z
  .object({
    actionType: z.string().min(1).max(80),
    reason: z.string().min(1).max(400),
  })
  .strict();
export const FinishTaskArgsSchema = z
  .object({
    summary: z.string().min(1).max(4000),
  })
  .strict();
export const CancelTaskArgsSchema = z
  .object({
    reason: z.string().max(400).optional(),
  })
  .strict();

export const DropdownArgsSchema = z
  .object({ refId: z.string().min(1).max(32), optionText: z.string().max(200) })
  .strict();
export const HoverArgsSchema = z.object({ refId: z.string().min(1).max(32) }).strict();
export const KeyboardShortcutArgsSchema = z
  .object({ key: z.string().max(32), modifiers: z.array(z.enum(['ctrl', 'shift', 'alt', 'command']).optional()) })
  .strict();
export const TableExtractionArgsSchema = z
  .object({ refId: z.string().min(1).max(32), maxRows: z.number().int().min(1).max(100).optional(), maxColumns: z.number().int().min(1).max(50).optional() })
  .strict();
export const ScreenshotArgsSchema = z
  .object({ tabId: z.string().min(1).max(64), fullPage: z.boolean().default(false) })
  .strict();
export const FileUploadArgsSchema = z
  .object({ refId: z.string().min(1).max(32), filePath: z.string().max(2048) })
  .strict();
export const HistoryArgsSchema = z.object({ steps: z.number().int().min(1).max(50) }).strict();

// Extend AgentToolName to include the new tools
export type ExtendedAgentToolName = 
  | AgentToolName
  | 'dropdown'
  | 'hover'
  | 'keyboardShortcut'
  | 'tableExtraction'
  | 'screenshot'
  | 'fileUpload'
  | 'handleNavigation';

export const TOOL_ARG_SCHEMAS: Record<ExtendedAgentToolName, z.ZodTypeAny> = {
  navigate: NavigateArgsSchema,
  search: SearchArgsSchema,
  observePage: ObservePageArgsSchema,
  listTabs: ListTabsArgsSchema,
  openTab: OpenTabArgsSchema,
  closeTab: CloseTabArgsSchema,
  switchTab: SwitchTabArgsSchema,
  clickElement: ClickElementArgsSchema,
  typeText: TypeTextArgsSchema,
  scrollPage: ScrollPageArgsSchema,
  extractText: ExtractTextArgsSchema,
  extractLinks: ExtractLinksArgsSchema,
  waitForCondition: WaitForConditionArgsSchema,
  verifyCondition: VerifyConditionArgsSchema,
  finishTask: FinishTaskArgsSchema,
  cancelTask: CancelTaskArgsSchema,
  requestApproval: RequestApprovalArgsSchema,
  dropdown: DropdownArgsSchema,
  hover: HoverArgsSchema,
  keyboardShortcut: KeyboardShortcutArgsSchema,
  tableExtraction: TableExtractionArgsSchema,
  screenshot: ScreenshotArgsSchema,
  fileUpload: FileUploadArgsSchema,
  handleNavigation: HistoryArgsSchema,
};

export function validateToolProposalArgs(
  tool: string,
  rawArgs: unknown
): { ok: true; tool: ExtendedAgentToolName; args: Record<string, unknown> } | { ok: false; reason: string } {
  if (!(tool in TOOL_ARG_SCHEMAS)) {
    return { ok: false, reason: `Tool "${tool}" is not in the bounded Autopilot registry.` };
  }
  const typedTool = tool as ExtendedAgentToolName;
  const schema = TOOL_ARG_SCHEMAS[typedTool];
  const parsed = schema.safeParse(rawArgs ?? {});
  if (!parsed.success) {
    return {
      ok: false,
      reason: `Malformed arguments for ${tool}: ${parsed.error.issues.map((i) => i.message).join('; ')}`,
    };
  }
  return { ok: true, tool: typedTool, args: parsed.data as Record<string, unknown> };
}
