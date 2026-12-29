# Daybook Security Specification

## 1. Data Invariants

1. **Strict Ownership Isolation**: Every document under `/users/{userId}` and its subcollections (`tasks`, `diary`) belongs strictly to the authenticated user whose `request.auth.uid == userId` and `data.ownerId == request.auth.uid`.
2. **Email Verification Gate**: Write operations require `request.auth.token.email_verified == true`.
3. **No PII in Firestore**: User emails and phone numbers are never stored in Firestore documents; display email is read transiently from `auth.currentUser` in client memory only.
4. **Immutable Ownership & Timestamps**: `ownerId` and `createdAt` can never change on update. `createdAt` must equal `request.time` on create; `updatedAt` must equal `request.time` on both create and update.
5. **Strict Key Allowlists & Boundaries**: Shadow/ghost fields are rejected on create (`hasOnly`) and update (`diff().affectedKeys().hasOnly(...)`). All strings have strict `.size()` caps synchronized verbatim with `firebase-blueprint.json`.
6. **Path ID Hardening**: Single-document operations validate `isValidId(id)` (`^[a-zA-Z0-9_\-]+$`, `<= 128` chars), and diary IDs must additionally match `^\d{4}-\d{2}-\d{2}$`.
7. **Secure List Queries**: `allow list` rules explicitly enforce `isOwner(userId)` AND `resource.data.ownerId == request.auth.uid`.

## 2. The "Dirty Dozen" Attack Payloads (All Must Return PERMISSION_DENIED)

1. **Cross-User Task Read**: User B calls `get /users/userA/tasks/task1` -> DENIED.
2. **Cross-User Diary List**: User B calls `list /users/userA/diary` -> DENIED.
3. **Spoofed Owner on Create**: User A writes `/users/userA/tasks/t1` with `ownerId: "userB"` -> DENIED.
4. **Unverified Email Write**: User with `email_verified: false` creates a task -> DENIED.
5. **Shadow Ghost Field**: User A creates a task containing extra key `isAdmin: true` -> DENIED.
6. **Oversized Title Poisoning**: User A writes a task with `title` length 500 (>160) -> DENIED.
7. **Oversized Diary Content**: User A writes a diary entry with `content` length 50000 (>15000) -> DENIED.
8. **Malformed Path ID**: User A creates `/users/userA/tasks/bad$id%20!` -> DENIED.
9. **Bad Date Format on Diary ID**: User A writes `/users/userA/diary/not-a-date` -> DENIED.
10. **Client-Spoofed Timestamp**: User A creates a task with `createdAt: Timestamp(2020-01-01)` instead of `serverTimestamp()` -> DENIED.
11. **Owner Reassignment on Update**: User A updates task setting `ownerId: "userB"` -> DENIED.
12. **Invalid Priority Enum**: User A updates task setting `priority: "critical_override"` -> DENIED.
