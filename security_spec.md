# Security Specification — Raneen Permanent International Line

## 1. Data Invariants
1. A virtual international line (`lineLocks/{normalized}`) is the global uniqueness lock across both Google-authenticated accounts and 4-digit PIN accounts.
2. Public availability lookups use `lineDirectory/{normalized}` (`{ active, ownerType, updatedAt }`), containing zero `ownerUid`, secrets, or PII, and every write must atomically match `getAfter(/lineLocks/{normalized})`.
3. `lineLocks/{normalized}` is readable only by the matching signed-in Google owner (`existing().ownerUid == request.auth.uid`). Releasing a PIN-owned lock requires presenting `proofEcho == existing().lockProof`, which is never readable by clients.
4. A Google user profile (`users/{userId}`) and its subcollections (`callHistory`, `contacts`) require `isEmailVerified()` and `request.auth.uid == userId`, with atomic `lineLocks` verification on line claim/change.
5. A 4-digit PIN identity uses an unguessable 128-bit random `accountId` (`pin_<32hex>`) in `pinAccounts/{accountId}` (storing `verifyHash`, never plaintext PIN or `lockProof`), resolved via exact 64-hex `pinLookup/{lookupProof}` (`allow list: if false`). Updating a PIN account's number atomically requires releasing the old `lineLocks/{oldNormalized}` (proving `lockProof`) and claiming the new `lineLocks/{newNormalized}` in the same batch.
6. No collection permits unrestricted `list` scraping or arbitrary shadow fields.

## 2. Adversarial Test Payloads ("Dirty Dozen")
1. **Unauthenticated Google Line Claim**: `create /lineLocks/966557778888` with `ownerType: "google"` and `auth: null` -> `PERMISSION_DENIED`.
2. **Owner UID Spoofing on Google Line Lock**: User A (`uidA`) attempts `create /lineLocks/966557778888` with `ownerUid: "uidB"` -> `PERMISSION_DENIED`.
3. **Shadow Field Injection on Line Lock**: `create /lineLocks/966557778888` with extra `{ isAdmin: true }` -> `PERMISSION_DENIED`.
4. **Oversized Document ID Poisoning**: `create /lineLocks/` with 300-char ID -> `PERMISSION_DENIED`.
5. **PIN Lock Hijack Without Secret `lockProof`**: Attacker attempts `update /lineLocks/966557778888` setting `active: false` with wrong `proofEcho` -> `PERMISSION_DENIED`.
6. **Non-Owner Google Line Deletion**: User B attempts `delete /lineLocks/966557778888` owned by User A -> `PERMISSION_DENIED`.
7. **Cross-User Profile Read (PII Guard)**: User B attempts `get /users/uidA` -> `PERMISSION_DENIED`.
8. **Blanket User/PIN List Scraping**: Any user attempts `list /users`, `list /pinAccounts`, `list /pinLookup`, or `list /lineDirectory` -> `PERMISSION_DENIED`.
9. **Orphaned Account Creation**: Client creates `users/uidA` or `pinAccounts/pin_...` without atomic `lineLocks` batch write -> `PERMISSION_DENIED`.
10. **PIN Account Hijack Without Releasing Old Lock**: Attacker knowing `accountId` attempts `update /pinAccounts/{accountId}` to change `normalized` without proving `lockProof` on old `lineLocks` -> `PERMISSION_DENIED`.
11. **Client-Forged Timestamp**: `create /users/uidA` or `pinAccounts/{accountId}` with past `createdAt` instead of `request.time` -> `PERMISSION_DENIED`.
12. **Directory Desync Attack**: Client writes `lineDirectory/{normalized}` `{ active: false }` without atomically updating `lineLocks/{normalized}` -> `PERMISSION_DENIED`.
