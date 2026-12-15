import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PLANS, quote, recommend, revenueScenario } from '../commercial/pricing.mjs';

test('community hard limit and no automatic overage', () => {
  assert.equal(quote({planId:'community',credits:1000}).firstInvoiceEstimateCents,0);
  const q=quote({planId:'community',credits:1001,allowOverage:true});
  assert.equal(q.allowed,false); assert.equal(q.firstInvoiceEstimateCents,null);
});
test('paid overage is opt in; partial thousand is rounded up', () => {
  assert.equal(quote({planId:'developer',credits:10001}).allowed,false);
  const q=quote({planId:'developer',credits:11001,allowOverage:true});
  assert.equal(q.overageBlocks,2); assert.equal(q.firstInvoiceEstimateCents,2500);
});
test('annual prepayment discounts subscription only, not overage', () => {
  const q=quote({planId:'professional',credits:101000,cycle:'annual',allowOverage:true});
  assert.equal(q.subscriptionCents,89000); assert.equal(q.monthlyOverageCents,200);
  assert.equal(q.firstInvoiceEstimateCents,89200); assert.equal(q.annualEquivalentCents,91400);
});
test('recommendation respects hard limits, compares annualized cost, returns null when no plan fits', () => {
  assert.equal(recommend({credits:1000}).planId,'community');
  assert.equal(recommend({credits:1001}).planId,'developer');
  assert.equal(recommend({credits:100000}).planId,'professional');
  assert.equal(recommend({credits:1000001}),null);
  assert.equal(recommend({credits:12000,allowOverage:true}).planId,'developer');
});
test('scenario uses integer cents and contribution excludes unmodeled costs', () => {
  assert.deepEqual(revenueScenario({planId:'professional',customers:100,creditsPerCustomer:100000,channelBasisPoints:2000,costPerThousandCents:20}),{
    currency:'USD',planId:'professional',customers:100,monthlyGrossCents:890000,annualizedGrossCents:10680000,
    monthlyChannelCents:178000,monthlyInfrastructureCents:200000,monthlyContributionCents:512000
  });
});
test('negative contribution is not hidden and free usage costs money', () => {
  assert.equal(revenueScenario({planId:'community',customers:1,creditsPerCustomer:1000,costPerThousandCents:20}).monthlyContributionCents,-20);
});
test('invalid types, out-of-range values, unknown plans and overflow fail closed', () => {
  for (const credits of [-1, NaN, Infinity, 1.5, '100', 1000000001]) assert.throws(()=>quote({planId:'developer',credits}));
  assert.throws(()=>quote({planId:'enterprise',credits:10}));
  assert.throws(()=>quote({planId:'developer',credits:10,cycle:'weekly'}));
  assert.throws(()=>quote({planId:'developer',credits:10,allowOverage:'true'}));
  assert.throws(()=>revenueScenario({planId:'developer',customers:1,creditsPerCustomer:20000}));
  assert.throws(()=>revenueScenario({planId:'developer',customers:1,creditsPerCustomer:1,channelBasisPoints:10001}));
  assert.throws(()=>revenueScenario({planId:'scale',customers:1000000,creditsPerCustomer:1000000000,costPerThousandCents:100000,allowOverage:true}));
  assert.ok(Object.isFrozen(PLANS) && PLANS.every(Object.isFrozen));
});
