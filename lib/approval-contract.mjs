// Routing metadata only. The host remains responsible for exact-call approval.
export function approvalMetadata({ name, inputSchema }) {
  const required = inputSchema?.required ?? [];
  const destructive = required.includes('confirm');
  const fields = inputSchema?.properties ?? {};
  if (name !== 'gh_subissue_link') {
    if (Object.hasOwn(fields, 'apply')) throw new Error(`Missing apply approval policy for ${name}`);
    return { destructive, confirmationRequired: destructive };
  }

  const bind = ['parentNodeId', 'childNodeId'];
  if (destructive || fields.apply?.type !== 'boolean' || required.includes('apply') ||
      (Object.hasOwn(fields.apply, 'default') && fields.apply.default !== false) ||
      !bind.every(key => required.includes(key) && fields[key]?.type === 'string')) {
    throw new Error('Sub-issue input schema no longer matches the conditional approval policy.');
  }
  return {
    destructive: false,
    // Older readers that ignore the condition must still gate the mutation.
    confirmationRequired: true,
    conditionalApproval: {
      parameter: 'apply', default: false, equals: true, bind,
      otherwise: 'readOnly',
    },
  };
}
