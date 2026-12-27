// One-way specification from the immutable v1 input, independent of SDK output.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

export const hash = bytes => createHash('sha256').update(bytes).digest('hex');
export const original = readFileSync(new URL('../contracts/tools.v1.json', import.meta.url));
assert.equal(hash(original), '421259e206897a378e302e2ffb410b0d51bef8cb95ae6e66d437fbc72f0fffab');
export const v1 = JSON.parse(original);
assert.equal(v1.schemaVersion, 1);
assert.equal(new Set(v1.tools.map(t => t.name)).size, 61);
assert.equal(v1.tools.length, 61);

export const inventory = [];
function migrate(tool) {
  const root = tool.inputSchema;
  const changes = [];
  function visit(schema, path) {
    if (Object.hasOwn(schema, '$ref')) {
      assert.deepEqual(Object.keys(schema), ['$ref']);
      assert.match(schema.$ref, /^#(\/properties\/[A-Za-z0-9_]+)+$/);
      const target = schema.$ref.slice(2).split('/').reduce((node, key) => {
        assert.ok(Object.hasOwn(node, key));
        return node[key];
      }, root);
      changes.push(path + ' inline ' + schema.$ref);
      return visit(target, path);
    }
    const next = { ...schema };
    if (schema.type === 'object') {
      if (!Object.hasOwn(schema, 'additionalProperties')) {
        assert.equal(schema, root);
        assert.deepEqual(schema.properties, {});
        changes.push('closed empty object');
        next.additionalProperties = false;
      }
      assert.equal(next.additionalProperties, false);
      next.properties = Object.fromEntries(Object.entries(schema.properties)
        .map(([key, field]) => [key, visit(field, path + '.' + key)]));
    }
    if (schema.items) next.items = visit(schema.items, path + '[]');
    if (schema.anyOf) next.anyOf = schema.anyOf.map((branch, i) => visit(branch, path + '.anyOf[' + i + ']'));
    if (schema.type === 'integer') {
      if (schema.minimum === undefined && schema.exclusiveMinimum === undefined) {
        next.minimum = Number.MIN_SAFE_INTEGER;
        changes.push(path + ' safe minimum');
      }
      if (schema.maximum === undefined && schema.exclusiveMaximum === undefined) {
        next.maximum = Number.MAX_SAFE_INTEGER;
        changes.push(path + ' safe maximum');
      }
    }
    return next;
  }
  const inputSchema = visit(root, '$');
  inventory.push([tool.name, changes]);
  return { ...tool, inputSchema };
}
export const expected = { ...v1, schemaVersion: 2, tools: v1.tools.map(migrate) };
