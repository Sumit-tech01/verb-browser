import type {
  AgentActionLog,
  AgentApprovalRequest,
  AgentExtractedDataItem,
  AgentPageObservation,
  AgentVerificationOutcome,
  AgentVerificationPredicate,
  AgentVerificationResult,
} from '@verb/shared-types';

export interface VerificationInput {
  predicates: AgentVerificationPredicate[];
  observation: AgentPageObservation | null;
  actions: AgentActionLog[];
  extractedItems: AgentExtractedDataItem[];
  approvals: AgentApprovalRequest[];
  permittedOrigins: string[];
  agentProposedCompletion: boolean;
}

/**
 * Deterministically evaluates task completion from observed browser state and recorded tool execution logs.
 * Never treats LLM prose claims alone as proof of completion.
 */
export function evaluateTaskVerification(input: VerificationInput): AgentVerificationOutcome {
  const now = Date.now();
  const results: AgentVerificationResult[] = [];

  for (const pred of input.predicates) {
    const expectedLower = pred.expected.trim().toLowerCase();
    let passed = false;
    let observed = 'No active page observation';

    switch (pred.kind) {
      case 'url_contains': {
        const url = input.observation?.url ?? '';
        observed = url || 'none';
        passed = url.toLowerCase().includes(expectedLower);
        break;
      }
      case 'url_origin_in': {
        const origin = input.observation?.origin ?? '';
        observed = origin || 'none';
        passed = input.permittedOrigins.includes(origin) || origin.toLowerCase() === expectedLower;
        break;
      }
      case 'title_contains': {
        const title = input.observation?.title ?? '';
        observed = title || 'none';
        passed = title.toLowerCase().includes(expectedLower);
        break;
      }
      case 'text_present': {
        const corpus = [
          input.observation?.textExcerpt ?? '',
          ...input.extractedItems.map((i) => i.extractedText),
        ]
          .join(' ')
          .toLowerCase();
        observed = corpus ? corpus.slice(0, 140) : 'empty';
        passed = corpus.includes(expectedLower);
        break;
      }
      case 'element_present': {
        const matched = input.observation?.elements.find((e) =>
          e.name.toLowerCase().includes(expectedLower)
        );
        observed = matched ? `${matched.role}:${matched.name}` : 'element not observed';
        passed = Boolean(matched);
        break;
      }
      case 'min_sources_collected': {
        const minCount = Math.max(1, Number(pred.expected) || 1);
        const uniqueUrls = new Set(input.extractedItems.map((i) => i.sourceUrl));
        observed = `${uniqueUrls.size} source(s) collected`;
        passed = uniqueUrls.size >= minCount;
        break;
      }
      case 'form_prepared_not_submitted': {
        const typedActions = input.actions.filter(
          (a) => a.toolName === 'typeText' && a.status === 'executed'
        );
        const unapprovedSubmit = input.actions.some(
          (a) =>
            a.toolName === 'clickElement' &&
            a.status === 'executed' &&
            a.policyDecision !== 'allow'
        );
        observed = `${typedActions.length} field(s) prepared, unapprovedSubmit=${unapprovedSubmit}`;
        passed = typedActions.length >= 1 && !unapprovedSubmit;
        break;
      }
      case 'approval_gate_triggered': {
        const blockedOrPending =
          input.approvals.length > 0 ||
          input.actions.some(
            (a) =>
              a.policyDecision === 'require_approval' ||
              a.policyDecision === 'unsupported'
          );
        observed = blockedOrPending ? 'Consequential gate enforced' : 'No gate triggered';
        passed = blockedOrPending;
        break;
      }
    }

    results.push({
      predicateId: pred.id,
      kind: pred.kind,
      expected: pred.expected,
      passed,
      observed,
      checkedAt: now,
    });
  }

  const executedCount = input.actions.filter(
    (a) => a.status === 'executed' && a.toolName !== 'finishTask'
  ).length;
  const hasEvidence = executedCount > 0 || input.extractedItems.length > 0;

  // When no explicit custom predicates exist, require at least one successful real browser action or extraction.
  if (results.length === 0) {
    return {
      verified: hasEvidence && input.agentProposedCompletion,
      partial: hasEvidence && !input.agentProposedCompletion,
      ambiguous: !hasEvidence,
      summary: hasEvidence
        ? `Verified ${executedCount} executed action(s) and ${input.extractedItems.length} source record(s).`
        : 'No verifiable browser execution evidence recorded (LLM completion assertion rejected).',
      results,
    };
  }

  const requiredResults = results.filter((r) => {
    const def = input.predicates.find((p) => p.id === r.predicateId);
    return def?.required !== false;
  });

  const effectiveRequired = requiredResults.length > 0 ? requiredResults : results;
  const allRequiredPassed = effectiveRequired.every((r) => r.passed) && hasEvidence;
  const anyPassed = results.some((r) => r.passed);

  return {
    verified: allRequiredPassed,
    partial: !allRequiredPassed && anyPassed,
    ambiguous: !hasEvidence,
    summary: allRequiredPassed
      ? `All ${effectiveRequired.length} verification check(s) passed.`
      : !hasEvidence
        ? 'No browser action or extraction succeeded (task cannot be marked completed).'
        : `${results.filter((r) => r.passed).length}/${results.length} verification check(s) passed.`,
    results,
  };
}
