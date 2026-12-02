# VegaDesk Security Specification & Dirty Dozen Threat Payloads

## 1. Data Invariants
1. Every document in `users`, `strategies`, `trades`, `backtests`, and `alerts` belongs strictly to one authenticated, email-verified user (`request.auth.uid == ownerId` or `userId`).
2. Users cannot list the `users` collection (PII isolation for `email`).
3. List queries on `strategies`, `trades`, `backtests`, and `alerts` enforce `resource.data.ownerId == request.auth.uid` on the server rule itself.
4. Once a `TradeExecution` reaches terminal status `CLOSED` or `CANCELLED`, it cannot be re-opened or mutated.
5. `ownerId`, `uid`, and `createdAt` are immutable after creation; `createdAt` and `updatedAt` must equal `request.time`.
6. All IDs match `^[a-zA-Z0-9_\-]+$` with length `<= 128`, and all strings/arrays are strictly bounded to prevent resource exhaustion.

## 2. The Dirty Dozen Malicious Payloads (Must Return PERMISSION_DENIED)
1. **Unauthenticated Read/Write**: Reading `/trades/t1` with `request.auth == null`.
2. **Unverified Email Write**: Creating a strategy when `request.auth.token.email_verified == false`.
3. **Cross-Tenant Identity Spoofing**: Creating `/strategies/s1` with `ownerId: "victim_uid"` while signed in as `"attacker_uid"`.
4. **Shadow Field Injection**: Creating `/users/{uid}` with an extra undocumented ghost key `isAdmin: true`.
5. **PII Blanket List Scrape**: Listing `/users` as any signed-in non-admin user.
6. **Unscoped List Query**: Listing `/trades` without filtering `ownerId == request.auth.uid`.
7. **ID Poisoning**: Creating `/strategies/{1500_char_id}` exceeding 128 characters or containing `/..`.
8. **Immutable Field Tampering**: Updating `/trades/t1` to change `ownerId` or `createdAt`.
9. **Terminal State Reversal**: Updating a `CLOSED` trade back to `OPEN`.
10. **Type Poisoning on Whitelisted Update**: Updating `status` on `/strategies/s1` to `12345` or `"UNKNOWN"` instead of `'ACTIVE' | 'PAUSED' | 'HALTED'`.
11. **Array Exhaustion**: Updating `users/{uid}.dashboardLayout` with 500 elements (exceeds max 12).
12. **Client Timestamp Forgery**: Creating `/alerts/a1` with a backdated `createdAt` not equal to `request.time`.
