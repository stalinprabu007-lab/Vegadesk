import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const rules = fs.readFileSync('firestore.rules', 'utf8');

test('Dirty Dozen security invariants are enforced in firestore.rules', () => {
  // 1 & 2. Default deny & verified user requirement
  assert.match(rules, /allow read, write: if false;/);
  assert.match(rules, /request\.auth\.token\.email_verified == true/);

  // 3. Cross-tenant identity spoofing blocked
  assert.match(rules, /data\.ownerId == request\.auth\.uid/);
  assert.match(rules, /data\.uid == userId && data\.uid == request\.auth\.uid/);

  // 4. Shadow field injection blocked via hasAll + hasOnly
  assert.match(rules, /data\.keys\(\)\.hasAll\(/);
  assert.match(rules, /data\.keys\(\)\.hasOnly\(/);

  // 5. PII blanket list scrape blocked on users
  assert.match(rules, /match \/users\/\{userId\}[\s\S]*allow list: if false;/);

  // 6. Unscoped list queries blocked on all user collections
  assert.match(rules, /allow list: if isVerifiedUser\(\) && resource\.data\.ownerId == request\.auth\.uid;/);

  // 7. ID poisoning blocked
  assert.match(rules, /id\.size\(\) <= 128 && id\.matches\('\^\[a-zA-Z0-9_\\\\-\]\+\$'\)/);

  // 8. Immutable fields locked on updates
  assert.match(rules, /incoming\(\)\.ownerId == existing\(\)\.ownerId/);
  assert.match(rules, /incoming\(\)\.createdAt == existing\(\)\.createdAt/);

  // 9. Terminal state locking on trades
  assert.match(rules, /existing\(\)\.status == 'OPEN'/);

  // 10 & 11. Type/enum checks and bounded array guard
  assert.match(rules, /data\.status in \['ACTIVE', 'PAUSED', 'HALTED'\]/);
  assert.match(rules, /data\.dashboardLayout is list && data\.dashboardLayout\.size\(\) >= 1 && data\.dashboardLayout\.size\(\) <= 12/);

  // 12. Temporal integrity enforced
  assert.match(rules, /incoming\(\)\.createdAt == request\.time/);
  assert.match(rules, /incoming\(\)\.updatedAt == request\.time/);
});
