import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
const source=html.match(/const dates=(Array\.from\(\{length:days\},.*?\}\));/);
assert.ok(source,'Recurring date generator must exist');
const dates=new Function('selected','days','return '+source[1]);
test('single day and maximum repeat period',()=>{
 assert.deepEqual(dates('2026-12-12',1),['2026-12-12']);
 const result=dates('2026-12-12',28);
 assert.equal(result.length,28);
 assert.equal(new Set(result).size,28);
 assert.equal(result.at(-1),'2027-01-08');
});
test('recurring schedule crosses month and year boundaries',()=>{
 assert.deepEqual(dates('2026-12-30',4),['2026-12-30','2026-12-31','2027-01-01','2027-01-02']);
 assert.deepEqual(dates('2028-02-28',3),['2028-02-28','2028-02-29','2028-03-01']);
});
test('calendar dates remain consecutive across UK clock change',()=>{
 assert.deepEqual(dates('2027-03-27',3),['2027-03-27','2027-03-28','2027-03-29']);
});
