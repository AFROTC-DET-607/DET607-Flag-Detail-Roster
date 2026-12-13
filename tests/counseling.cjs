const assert = require('node:assert/strict');
const fs = require('node:fs');
const src = fs.readFileSync('counseling.js','utf8');
const { render, guidance } = require('node:vm').runInNewContext(
  src.slice(src.indexOf('  const escapeHtml'),src.indexOf('  const isStaff')) +
  '({render:noticeMarkup, guidance:currentStageOneGuidance})');
const pending = { stage:1, counseling_kind:'FLAG_DETAIL_NO_SHOW', status:'AWAITING_CADET_SIGNATURE',
  drafted_text:'To: <test>\r\n\r\n1. Summary of Counseling: Old requirement' };
const signed = Object.freeze({...pending, status:'SIGNED_AWAITING_REVIEW', signed_at:'2026-12-11'});
assert.match(render(pending),/To: &lt;test&gt;/);
assert.doesNotMatch(render(pending),/Old requirement|<details/);
assert.equal(render(pending).split('Accountability Rule').length,2);
const html=render(signed);
assert.match(html,/<details [^>]+><summary.*original signed notice.*Old requirement.*<\/details>/s);
assert.doesNotMatch(html,/<test>/);
assert.match(html.split('</details>')[1],/Accountability Rule/);
assert.doesNotMatch(html.split('</details>')[1],/Old requirement/);
assert.doesNotMatch(render({...signed,drafted_text:'Heading\n\n'+guidance}),/<details/);
for (const change of [{stage:2},{stage:3},{counseling_kind:'POC_LEADERSHIP'},{status:'VOIDED'}]) {
  assert.doesNotMatch(render({...signed,...change}),/Accountability Rule/);
}
console.log('Stage 1 notice checks passed');
