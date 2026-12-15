// Proposal only. This module quotes prices; it does not grant access or collect money.
// All monetary values are integer USD cents. Credits are measured service units,
// not GitHub requests, not permissions, and not local/self-hosted usage.
export const CATALOG_VERSION = '2026-12-pilot.1';
export const PLANS = Object.freeze([
  { id: 'community', monthlyCents: 0, credits: 1000, overagePerThousandCents: null, concurrency: 2 },
  { id: 'developer', monthlyCents: 1900, credits: 10000, overagePerThousandCents: 300, concurrency: 10 },
  { id: 'professional', monthlyCents: 8900, credits: 100000, overagePerThousandCents: 200, concurrency: 50 },
  { id: 'growth', monthlyCents: 24900, credits: 500000, overagePerThousandCents: 150, concurrency: 100 },
  { id: 'scale', monthlyCents: 49900, credits: 1000000, overagePerThousandCents: 100, concurrency: 250 },
].map(Object.freeze));
export const MAX_CREDITS = 1_000_000_000;
function boundedInteger(value, name, max = MAX_CREDITS) {
  if (!Number.isSafeInteger(value) || value < 0 || value > max) throw new RangeError(`${name} must be an integer between 0 and ${max}`);
  return value;
}
function getPlan(id) {
  const plan = PLANS.find(p => p.id === id);
  if (!plan) throw new RangeError('Unknown plan; enterprise pricing requires a contract.');
  return plan;
}
export function quote({ planId, credits, cycle = 'monthly', allowOverage = false }) {
  const plan = getPlan(planId);
  boundedInteger(credits, 'credits');
  if (!['monthly', 'annual'].includes(cycle)) throw new RangeError('Unknown billing cycle');
  if (typeof allowOverage !== 'boolean') throw new TypeError('allowOverage must be boolean');
  const excess = Math.max(0, credits - plan.credits);
  const allowed = excess === 0 || (allowOverage && plan.overagePerThousandCents !== null);
  const overageBlocks = allowed ? Math.ceil(excess / 1000) : null;
  const overageCents = allowed ? overageBlocks * (plan.overagePerThousandCents ?? 0) : null;
  const subscriptionCents = plan.monthlyCents * (cycle === 'annual' ? 10 : 1);
  return { catalogVersion: CATALOG_VERSION, currency: 'USD', planId, cycle, credits,
    includedMonthlyCredits: plan.credits, excessCredits: excess, allowed, subscriptionCents,
    overageBlocks, monthlyOverageCents: overageCents,
    // For annual plans this equals the annual prepayment plus ONE month's overage.
    firstInvoiceEstimateCents: allowed ? subscriptionCents + overageCents : null,
    // Annual recurring estimate assumes identical usage each month, not pooled credits.
    annualEquivalentCents: allowed ? (cycle === 'annual' ? subscriptionCents : subscriptionCents * 12) + overageCents * 12 : null };
}
export function recommend({ credits, cycle = 'monthly', allowOverage = false }) {
  const quotes = PLANS.map(p => quote({ planId: p.id, credits, cycle, allowOverage })).filter(q => q.allowed);
  return quotes.sort((a, b) => a.annualEquivalentCents - b.annualEquivalentCents || a.includedMonthlyCredits - b.includedMonthlyCredits)[0] ?? null;
}
export function revenueScenario({ planId, customers, creditsPerCustomer, channelBasisPoints = 0, costPerThousandCents = 0, allowOverage = false }) {
  boundedInteger(customers, 'customers', 1_000_000);
  boundedInteger(channelBasisPoints, 'channelBasisPoints', 10_000);
  boundedInteger(costPerThousandCents, 'costPerThousandCents', 100_000);
  const q = quote({ planId, credits: creditsPerCustomer, allowOverage });
  if (!q.allowed) throw new RangeError('Usage exceeds plan limit without approved overage');
  // BigInt intermediates prevent overflow during multiplications before rounding.
  const gross = BigInt(q.firstInvoiceEstimateCents) * BigInt(customers);
  const fee = (gross * BigInt(channelBasisPoints) + 5000n) / 10000n;
  const cost = (BigInt(creditsPerCustomer) * BigInt(customers) * BigInt(costPerThousandCents) + 999n) / 1000n;
  const safe = n => { const x = Number(n); if (!Number.isSafeInteger(x)) throw new RangeError('Scenario exceeds safe integer cents'); return x; };
  return { currency: 'USD', planId, customers, monthlyGrossCents: safe(gross), annualizedGrossCents: safe(gross * 12n),
    monthlyChannelCents: safe(fee), monthlyInfrastructureCents: safe(cost), monthlyContributionCents: safe(gross - fee - cost) };
}
