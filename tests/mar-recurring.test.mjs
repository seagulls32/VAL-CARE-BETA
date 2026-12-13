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

const duplicateSource=html.match(/if\((schedules\.some\(x=>dates\.includes\(x\.date\).*?)\)\)\{alert\('A matching medication/);
assert.ok(duplicateSource,'Duplicate schedule check must exist');
const duplicate=new Function('schedules','dates','v','const times=v.times||[v.due];return '+duplicateSource[1]+')');
test('overlapping recurring medication detects matching name and time',()=>{
 const existing=[{name:' Fictional A ',date:'2026-12-21',due:'09:00'}];
 const period=dates('2026-12-20',3);
 assert.equal(duplicate(existing,period,{name:'Fictional A',times:['08:00','09:00']}),true);
 assert.equal(duplicate(existing,period,{name:'fictional a',due:'09:00'}),true);
 assert.equal(duplicate(existing,period,{name:'Fictional A',due:'10:00'}),false);
 assert.equal(duplicate(existing,period,{name:'Fictional B',due:'09:00'}),false);
 assert.equal(duplicate(existing,dates('2026-12-24',2),{name:'Fictional A',due:'09:00'}),false);
});

test('scheduled medication instructions are optional for legacy records and escaped in the MAR',()=>{
 assert.ok(html.includes('name=instructions maxlength=2000'));
 assert.ok(html.includes('instructions:v.instructions.trim()'));
 assert.equal(html.split("E(x.instructions)").length-1,2);
 const rules=readFileSync(new URL('../firestore.rules',import.meta.url),'utf8');
 assert.ok(rules.includes("!('instructions' in request.resource.data)"));
 assert.ok(rules.includes('request.resource.data.instructions.size() <= 2000'));
});

test('discontinued doses retain schedule and block outcome creation',()=>{assert.ok(html.includes('if(cancelled.exists())throw'));assert.ok(html.includes('!o&&!cancellation&&writable'));const rules=readFileSync(new URL('../firestore.rules',import.meta.url),'utf8');assert.ok(rules.includes('!existsAfter(/databases/$(database)/documents/marDiscontinuations/$(id))'));});

test('prescription changes are separate and checked in administration transaction',()=>{assert.ok(html.includes("doc(db,'marChanges',id)"));assert.ok(html.includes('Prescription changed; review before recording'));assert.ok(html.includes('Discontinue matching future doses'));});

test('group discontinuation uses bounded batches and reports partial completion',()=>{assert.ok(html.includes('targets.slice(offset,offset+9)'));assert.ok(html.includes('Incomplete discontinuation:'));assert.ok(!html.includes('targets.length>9'));});

test('repeat amendments archive previous details and compare server revision',()=>{assert.ok(html.includes('tx.set(archive,prior.data())'));assert.ok(html.includes('!revised.data().createdAt.isEqual(change.createdAt)'));});

test('bulk amendments preview matching future doses and report partial completion',()=>{assert.ok(html.includes('targets.slice(offset,offset+3)'));assert.ok(html.includes('Incomplete bulk amendment:'));assert.ok(html.includes('data-bulk-change'));assert.ok(html.includes('Review dates:'));});
