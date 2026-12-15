import {test} from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';
import {parseReport,comparison,stable} from '../viewer/reports.js';
const fixture=kind=>JSON.parse(fs.readFileSync(new URL('../examples/'+kind+'.json',import.meta.url),'utf8'));
test('all three existing adapters preserve their data',()=>{for(const kind of ['mouse','controller','phone-intake']){const value=fixture(kind);assert.deepEqual(parseReport(JSON.stringify(value)),value);}});
test('conditions compare independent of JSON object key order',()=>{const a=fixture('mouse'),b=structuredClone(a);b.conditions=Object.fromEntries(Object.entries(b.conditions).reverse());assert(comparison(a,b).compatible);b.conditions.input='trackpad';assert(!comparison(a,b).compatible);b.conditions=a.conditions;b.version='future';assert(comparison(a,b).reasons.includes('версия'));});
test('invalid counters, missing samples and arbitrary health states are rejected',()=>{let a=fixture('mouse');a.summary.totalClicks='1';assert.throws(()=>parseReport(JSON.stringify(a)));a=fixture('controller');a.resting_axes.left_y.mean=0;assert.throws(()=>parseReport(JSON.stringify(a)));a=fixture('phone-intake');Object.values(a.checks)[0].status='healthy';assert.throws(()=>parseReport(JSON.stringify(a)));});
test('file, nesting, numeric and journal bounds are enforced',()=>{const a=fixture('mouse');assert.throws(()=>parseReport(' '.repeat(1048577)));let nested=0;for(let i=0;i<20;i++)nested=[nested];assert.throws(()=>parseReport(JSON.stringify({...a,extra:nested})));assert.throws(()=>parseReport(JSON.stringify(a).replace('"totalClicks":1','"totalClicks":1e999')));assert.throws(()=>parseReport(JSON.stringify({...a,observations:new Array(513).fill({kind:'down'})})));});
test('script text and special property names remain inert data',()=>{const a=fixture('mouse');a.comment='<script>alert(1)</script>';a.conditions=JSON.parse('{"__proto__":{"polluted":true},"input":"mouse"}');const value=parseReport(JSON.stringify(a));assert.equal(value.comment,a.comment);assert.equal({}.polluted,undefined);assert.equal(typeof stable(value),'string');});
test('nested objects and arrays are distinct in comparisons and report identities',()=>{
 const before=fixture('mouse'),after=structuredClone(before);
 before.conditions.measurement={mode:'touch'};
 after.conditions.measurement=[['mode','touch']];
 assert.deepEqual(parseReport(JSON.stringify(before)),before);
 assert.deepEqual(parseReport(JSON.stringify(after)),after);
 assert.notEqual(stable(before),stable(after));
 assert.equal(comparison(before,after).compatible,false);
});

test('an unnamed mouse can be opened but cannot confirm the same device',()=>{
 for(const device of ['', '   ']){
  const mouse={...fixture('mouse'),device};
  const parsed=parseReport(JSON.stringify(mouse));
  assert.deepEqual(parsed,mouse);
  assert.equal(comparison(parsed,parsed).compatible,false);
  for(const kind of ['controller','phone-intake'])
   assert.throws(()=>parseReport(JSON.stringify({...fixture(kind),device})));
 }
 for(const device of [null,undefined,3,'X'.repeat(401)])
  assert.throws(()=>parseReport(JSON.stringify({...fixture('mouse'),device})));
});
