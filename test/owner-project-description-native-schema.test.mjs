import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {buildSchema,parse,validate} from 'graphql';
import {nativeDescriptionDocuments as docs} from '../pilots/mobile-approval/audited-project-description-native-documents.mjs';

test('pinned native GraphQL schema exact single description field mutation',()=>{
 const schema=buildSchema(readFileSync(new URL('../node_modules/@octokit/graphql-schema/schema.graphql',import.meta.url),'utf8'));
 for(const doc of Object.values(docs))assert.deepEqual(validate(schema,parse(doc)),[]);
 const fields=parse(docs.write).definitions[0].selectionSet.selections;
 assert.deepEqual(fields.map(x=>x.name.value),['updateProjectV2']);
 assert.deepEqual(fields[0].arguments[0].value.fields.map(x=>x.name.value),['projectId','shortDescription']);
});
