/**
 * Resolve dotted paths like "trigger_1.body.message" against a context map.
 */
export function getPathValue(context: Record<string, unknown>, dottedPath: string): unknown {
  const parts = dottedPath.trim().split('.');
  let current: unknown = context;
  for (const part of parts) {
    if (current === null || current === undefined || typeof current !== 'object') {
      return undefined;
    }
    current = (current as Record<string, unknown>)[part];
  }
  return current;
}

/**
 * Interpolate {{nodeId.field}} placeholders safely without arbitrary code execution.
 */
export function resolveTemplate(template: unknown, context: Record<string, unknown>): unknown {
  if (typeof template === 'string') {
    const exactMatch = template.match(/^\{\{\s*([^}]+)\s*\}\}$/);
    if (exactMatch) {
      const resolved = getPathValue(context, exactMatch[1]);
      return resolved ?? '';
    }
    return template.replace(/\{\{\s*([^}]+)\s*\}\}/g, (_, expr: string) => {
      const value = getPathValue(context, expr);
      if (value === undefined || value === null) return '';
      return typeof value === 'object' ? JSON.stringify(value) : String(value);
    });
  }

  if (Array.isArray(template)) {
    return template.map((item) => resolveTemplate(item, context));
  }

  if (template && typeof template === 'object') {
    const result: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(template)) {
      result[k] = resolveTemplate(v, context);
    }
    return result;
  }

  return template;
}

export type ConditionOperator = 'equals' | 'not_equals' | 'contains' | 'gt' | 'lt';

export function evaluateCondition(
  leftRaw: unknown,
  operator: ConditionOperator,
  rightRaw: unknown,
  context: Record<string, unknown>
): boolean {
  const left = resolveTemplate(leftRaw, context);
  const right = resolveTemplate(rightRaw, context);

  switch (operator) {
    case 'equals':
      return String(left ?? '') === String(right ?? '');
    case 'not_equals':
      return String(left ?? '') !== String(right ?? '');
    case 'contains':
      return String(left ?? '').toLowerCase().includes(String(right ?? '').toLowerCase());
    case 'gt':
      return Number(left) > Number(right);
    case 'lt':
      return Number(left) < Number(right);
    default:
      return false;
  }
}
