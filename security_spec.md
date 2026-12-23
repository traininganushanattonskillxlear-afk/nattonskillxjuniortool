# Security Specification — NATTON SkillX Junior Lesson Studio

## 1. Data Invariants

1. **Ownership & Isolation**: Every document in `/lessons/{lessonId}` belongs strictly to the authenticated teacher identified by `ownerId == request.auth.uid`. Teachers can only read, list, create, update, and delete their own lessons.
2. **Email Verification**: Every write (`create`, `update`, `delete`) requires `request.auth != null && request.auth.token.email_verified == true`.
3. **Grade Architecture Integrity**:
   - `grade_type` must be strictly one of: `CLASS_4`, `CLASS_5`, `CLASS_6`, `CLASS_7`, `CLASS_8`, `CLASS_9`, `CLASS_4_TO_9`.
   - `target_grades` must be a non-empty list (size 1–6) containing only values from `['4','5','6','7','8','9']`.
   - If `grade_type == 'CLASS_4_TO_9'`, `isCombined == true` and `target_grades.size() == 6`.
   - If `grade_type != 'CLASS_4_TO_9'`, `isCombined == false` and `target_grades.size() == 1`.
4. **No PII Storage**: User emails, phone numbers, and addresses are never stored inside `/lessons`.
5. **Immutability & Temporal Integrity**:
   - `ownerId` and `createdAt` are immutable after creation.
   - `createdAt == request.time` on create; `updatedAt == request.time` on update.
6. **Strict Keys & Action-Based Updates**:
   - `create` enforces exact `hasAll` and `hasOnly` allowed keys.
   - `update` wraps `isValidLesson(incoming())` first and partitions updates into explicit `affectedKeys().hasOnly(...)` actions (`updateVideoSettings`, `updateContent`).

## 2. The "Dirty Dozen" Malicious Payloads (All Must Return `PERMISSION_DENIED`)

1. Unauthenticated read or list on `/lessons`.
2. Authenticated read of another teacher's `/lessons/{otherLessonId}`.
3. Unscoped `list` query without `where('ownerId', '==', uid)`.
4. `create` with spoofed `ownerId` belonging to another user.
5. `create` with unverified email (`email_verified: false`).
6. `create` with invalid `grade_type: "CLASS_12"`.
7. `create` with `grade_type: "CLASS_4_TO_9"` and `isCombined: false` or `target_grades: ["4"]`.
8. `create` with shadow/ghost field (`isAdmin: true`).
9. `create` with poisoned document ID containing invalid characters or length > 128.
10. `update` attempting to mutate `ownerId` or `createdAt`.
11. `update` with client-forged `updatedAt` timestamp (`!= request.time`).
12. `update` injecting a 10KB string into `title` or an invalid type into `includedQuestionLevels`.
