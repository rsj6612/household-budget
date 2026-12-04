# Supabase 기기 간 동기화 작업 인수인계

> **다음 세션의 첫 번째 할 일:** 사용자가 Supabase Dashboard에서 현재 서버 데이터 백업/PITR 복구 가능 여부를 확인하고, `transactions`·`categories` 및 신규 동기화 테이블의 실제 schema, RLS 정책, grants 상태를 **읽기 전용으로** 점검해 기록합니다. 이 점검과 명시적 승인이 끝나기 전에는 migration을 실행하지 않습니다.

## 1. 목적과 현재 목표

- **프로젝트 목적:** 개인 가계부를 휴대전화와 PC에서 같은 Supabase 로그인 계정으로 사용합니다.
- **현재 목표:** 거래·카테고리 및 예산·정기 거래 정보를 기기 간에 일관되게 동기화하고, 각 기기의 기존 localStorage/백업을 서버 데이터와 충돌 없이 안전하게 이전할 경로를 준비합니다.
- 거래/카테고리가 이미 서버에 있을 수 있고 PC와 휴대전화 localStorage가 다를 수 있습니다. 로컬 자동 업로드, 데이터 삭제, 서버 전체 교체는 현재 이전 기능의 범위가 아닙니다.

## 2. 출처 표시 규칙과 현재 상태

- **저장소에서 확인:** 아래 경로의 현재 파일 내용을 이번 세션에서 직접 확인했습니다.
- **사용자 제공 보고 기준:** 직전 작업 대화에서 “원격 Supabase에 접속하거나 SQL을 실행하지 않았다”고 전달되었습니다. 최신 사용자의 상태 보고로도 migration 미적용 상태라고 전달됐습니다. 저장소 코드만으로 원격 DB의 적용 상태를 증명할 수는 없습니다.
- **미확인:** 실제 프로젝트 DB schema/policy/grants, 원격 migration 기록, backup/PITR, staging 및 실사용 상태.
- 프로젝트 폴더에서 `git status`/`git diff`를 요청했으나 이 위치는 Git 저장소로 인식되지 않아 diff를 확인하지 못했습니다. 따라서 변경 파일 목록은 현재 파일 내용 및 이전 대화 요약에 근거하며, 현재 브랜치의 변경 이력 검증은 **미확인**입니다.
- 비밀 파일의 값은 읽지 않았습니다. 폴더 목록에는 `.env.local`이 보였지만 내용이나 실제 설정값은 열어보지 않았습니다. `.env.example`에서 확인한 변수 이름은 `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`입니다. 앱은 기존 공개 `VITE_SUPABASE_ANON_KEY`도 호환합니다. service-role/secret key, DB 비밀번호, token은 프런트엔드에 넣지 않습니다.

## 3. 현재 구조와 한계

### 저장 경로

| 자료 | 데모/로컬 모드 | Supabase 설정 모드 |
|---|---|---|
| 거래 | `dalgeul.demo.transactions.v1` localStorage | `public.transactions`; 사용자 ID 조건으로 조회·수정·삭제 |
| 사용자 카테고리 | `dalgeul.demo.categories.v1` localStorage | `public.categories`; 앱에서 계정 사용자 항목 조회/추가 |
| 월 예산 | `dalgeul.monthly-budgets.v1` localStorage | `public.monthly_budgets` |
| 카테고리 예산 | `dalgeul.category-budgets.v1` localStorage | `public.category_budgets` |
| 정기 거래·생성 상태 | `dalgeul.fixed-expenses.v1` localStorage envelope의 `items`/`generations` | `public.fixed_expenses`, `public.fixed_expense_generations` |
| 글자 크기 | `dalgeul.ui.font-size.v1` localStorage | 기기별 localStorage |

코드 근거: [`transactionRepository.ts`](../src/transactionRepository.ts:137), [`budgetRepository.ts`](../src/budgetRepository.ts:37), [`categoryBudgetRepository.ts`](../src/categoryBudgetRepository.ts:34), [`fixedExpenseRepository.ts`](../src/fixedExpenseRepository.ts:67), [`syncRepositories.ts`](../src/syncRepositories.ts:66).

### 로그인/격리와 백업

- 앱은 `VITE_SUPABASE_URL`과 공개 publishable key 또는 기존 공개 anon key가 모두 설정된 경우 Supabase client를 생성하고, 세션 지속/갱신을 설정합니다. 코드 수준 동작은 확인했으나 실제 Auth 프로젝트 설정은 **미확인**입니다. 근거: [`supabase.ts`](../src/supabase.ts:3), [`.env.example`](../.env.example:1).
- repository 쿼리는 인증 사용자 ID를 조건으로 사용하며, migration은 신규 4개 테이블에 RLS를 활성화하고 `authenticated` 대상 소유자 CRUD 정책/grants를 선언합니다. `SECURITY INVOKER`, 인증 검사, `auth.uid()` 소유자 범위가 포함됩니다. 이는 저장소 코드/SQL 내용일 뿐 실제 원격 RLS 적용 및 강제 동작은 **미확인**입니다. 기존 `transactions`/`categories`의 실제 RLS도 **미확인**입니다.
- 로그아웃/사용자 전환 때 React 화면 데이터를 지우고 로딩 revision으로 이전 계정의 늦은 응답을 무시하는 코드가 있습니다. budget effect도 cleanup flag로 이전 결과 반영을 막습니다. 이는 코드 확인 사항이며 사용자 A/B 실계정 전환 테스트는 **미수행**입니다. 근거: [`App.tsx`](../src/App.tsx:200), [`App.tsx`](../src/App.tsx:235), [`App.tsx`](../src/App.tsx:264).
- 기존 로컬 JSON 형식(`dalgeul-local-data-backup`, version 1)은 알려진 localStorage 키만 내보냅니다. Supabase에서 저장되는 서버 거래·카테고리 등은 이 로컬 파일에 자동 포함되지 않습니다. 별도 계정 export RPC는 migration에 정의돼 있지만, 실제 적용 전에는 호출되지 않습니다. 근거: [`localDataBackup.ts`](../src/localDataBackup.ts:1), [`LocalDataBackupControls.tsx`](../src/LocalDataBackupControls.tsx:35), migration export 함수 [`export_dalgeul_account_data()`](../supabase/migrations/202612010001_add_user_budget_recurring_sync.sql:113).
- PC와 휴대전화의 localStorage는 서로 독립적이므로 서로 다른 예산/정기 데이터를 보유할 수 있습니다. 같은 도메인 키에 다른 값이 있으면 조용한 자동 병합은 데이터 손실을 일으킬 수 있어, 각 기기 백업을 보존하고 병합 preview에서 중복/충돌을 확인해야 합니다.

## 4. 이번까지 준비된 변경

저장소에서 확인한 현재 구현:

- 환경 설정은 [`supabase.ts`](../src/supabase.ts:3)에서 `VITE_SUPABASE_PUBLISHABLE_KEY` 우선, 기존 `VITE_SUPABASE_ANON_KEY` fallback을 허용합니다. `.env.example`에는 publishable key 변수명이 기록되어 있습니다.
- 월 예산, 카테고리 예산, 정기 항목, 정기 생성 상태의 로그인 사용자 scoped Supabase repository가 [`syncRepositories.ts`](../src/syncRepositories.ts:66)에 있고, 기존 repository facade가 Supabase/로컬 구현을 선택합니다.
- 계정 바뀔 때 화면 state reset과 stale data-load 무시가 [`App.tsx`](../src/App.tsx:247)에 구현되어 있습니다. 이는 코드 동작 설명이며 실제 계정 전환/RLS 검증으로 간주하지 않습니다.
- 현재 브라우저 자료와 복수 백업 JSON을 읽기 전용으로 정규화/병합하는 preview가 [`previewLocalMigration()`](../src/syncRepositories.ts:252), [`previewBackupFiles()`](../src/syncRepositories.ts:266)에 있습니다. UI는 복수 파일을 검증하고 제거할 수 있게 하며 source별 건수, 동일 중복, 파일 간 충돌, 서버 충돌을 표시합니다. 충돌 값은 입력 파일 순서에 따라 기존/incoming으로 비교됩니다.
- 가져오기는 `monthlyBudgets`, `categoryBudgets`, `fixedExpenses`, `generations`만 RPC payload에 담습니다. 기존 서버 거래/카테고리를 가져오거나 삭제하지 않고, 서버 데이터가 비어 있어야 한다는 조건도 없습니다. `keep-server`/`use-import` 선택과 별도 확인 후에만 RPC를 요청합니다. 관련 구현은 [`applyImportConflictPolicy()`](../src/syncRepositories.ts:302), [`importLocalMigration()`](../src/syncRepositories.ts:341), UI의 [`confirmLocalMigration()`](../src/App.tsx:457)입니다.
- migration은 [`202612010001_add_user_budget_recurring_sync.sql`](../supabase/migrations/202612010001_add_user_budget_recurring_sync.sql:1) 한 파일입니다. `transactions`/`categories`의 DDL·정책·쓰기 작업은 포함하지 않으며, import RPC는 두 도메인 payload를 거부합니다. 신규 테이블 이름에 기존 RLS policy가 있으면 예외로 중단하고 정책을 삭제/교체하지 않습니다. 전체 SQL 파일은 `BEGIN`/`COMMIT`을 사용합니다.
- 계획/복구 문서는 [`cross-device-sync-plan.md`](cross-device-sync-plan.md:1)에 갱신되어 있습니다.
- mock repository 테스트는 [`syncRepositories.test.ts`](../src/syncRepositories.test.ts:1), migration 문자열 기반 검사와 테스트 실행 목록은 [`run-tests.mjs`](../scripts/run-tests.mjs:7)에 있습니다.

### 가져오기 정책을 다시 확인할 사항

- 같은 키·같은 값은 중복 처리하고, 다른 값은 충돌로 보여 줍니다. 서버 충돌은 “기존 서버 값 유지” 또는 “가져오기 값 적용”을 택합니다. 파일끼리 충돌하는 경우 현재 preview는 마지막으로 읽힌 출처의 다른 값을 incoming으로 두므로 파일 선택 순서/출처를 검토해야 합니다.
- 서버 미리보기 이후 실제 DB 값이 바뀌는 동시성은 snapshot version을 이용해 감지하지 않습니다. migration의 advisory lock은 RPC 동시 호출을 직렬화하는 의도이지, 오래된 미리보기 기준 변경을 전부 거부한다는 보장은 아닙니다.
- legacy 정기 ID 및 generation transaction ID는 결정적 UUID로 변환됩니다. 거래 행은 전송하지 않으며, generation의 transaction ID가 서버 거래와 실제로 연결되는지는 보장/검증되지 않았습니다.
- 현재 SQL의 row-count 검사 및 conflict 처리의 모든 경계조건은 mock/정적 검사만 했습니다. PostgreSQL에서의 `ON CONFLICT`, RLS, FK/unique 충돌, 예외 시 rollback은 격리 환경에서 확인해야 합니다.

## 5. 검증 결과

**직전 세션 실행 로그(사용자 제공 세션의 CLI 결과):**

- `npm test`: 성공. 10개 테스트 스위트 통과. 특히 migration SQL 정책/원자 import 텍스트 assertion, 인증 거부, owner filter, 복수 백업 중복/충돌, 거래/카테고리 payload 제외 및 기존 서버 거래 fixture 보존을 확인했습니다.
- `npm run build`: 성공. `tsc -b`와 Vite production build 통과.
- Node/npm 경고: Node.js `v27.0.0-alpha.0.1.0`에서 npm `11.13.0`이 지원 범위(`^20.17.0 || >=22.9.0`) 밖이라고 알렸으나 두 명령은 성공했습니다. 재검증 환경은 Node LTS/프로젝트 지원 범위 사용을 권장합니다.

**해석 경계:**

- 테스트는 synthetic storage/fake Supabase client와 migration 파일 정규식/문자열 assertion입니다. SQL이 실제 PostgreSQL parser에서 성공했는지, migration이 실제 schema와 호환되는지, 실제 RLS 정책이 다른 사용자/anon 접근을 차단하는지 검증하지 않습니다.
- 빌드 성공은 TypeScript 및 frontend bundle 검증이며 원격 API나 DB 검증이 아닙니다.
- 현재 세션에서는 새 테스트/빌드를 다시 실행하지 않았습니다. 위 결과는 직전 세션 로그에 따른 것이므로, 다음 변경 이후에는 재실행해야 합니다.

## 6. 미완료 사항 및 위험

아래 항목은 모두 **미확인 또는 미수행**입니다. 직전 사용자의 보고는 “migration 미적용, 원격 접속/SQL 실행 금지”였으나, 새 세션에서 현재 상태를 사용자가 다시 확인하기 전까지 원격 DB 상태를 단정하지 않습니다.

- 원격 Supabase에 migration이 적용됐는지 및 migration history: **미확인** (사용자 제공 직전 보고: 미적용).
- 실제 `transactions`, `categories` 및 migration 대상 신규 테이블의 columns, constraints, indexes, triggers: **미확인**.
- 실제 RLS 활성 상태와 모든 policy/grants 및 anon 접근: **미확인**.
- Supabase backup/PITR 설정, 최근 backup 시점 및 복구 권한/절차: **미확인**.
- staging/격리 프로젝트에서 migration 및 anon/계정 A/B RLS 테스트: **미수행**.
- 실제 두 기기 브라우저 로그인/동기화 검증, 개인 데이터 이전, 배포: **미수행**.
- 함수 원자성/rollback, legacy generation과 transaction 연결 의미, 충돌 시 동시 변경, 테이블/정책이 일부 선행 존재한 경우의 적용/복구: 실제 PostgreSQL에서 **미검증**.
- migration은 새 테이블에 정책이 있으면 중단합니다. 이 migration의 일부 또는 전부가 이미 수동 적용된 경우 무조건 재실행하지 말고, 먼저 schema/policies/history를 확인해야 합니다. `CREATE TABLE IF NOT EXISTS`가 기존 구조를 교정해 주는 것도 아닙니다.
- `transactions`/`categories`를 건드리지 않는 설계라도 운영 적용 전 데이터 백업과 DDL/RLS 검토는 필수입니다. 이 문서는 migration 실행 승인이 아닙니다.

## 7. 현재 상태 한 줄 요약

**코드·mock/static 테스트 및 빌드는 준비된 것으로 직전 세션 로그에 기록되어 있으나, 원격 migration 적용과 실제 DB/RLS 검증은 완료된 것으로 취급하면 안 됩니다.** 저장소의 migration 파일 존재는 확인되지만 원격 적용 여부는 파일만으로 판정할 수 없습니다. 운영 적용을 승인하거나 실행하지 말고, 아래 선행 조건부터 처리합니다.

## 8. 다음 작업 순서

각 단계는 앞 단계의 완료와 사용자 승인을 받은 후 하나씩 진행합니다.

1. **서버 데이터 백업 및 복구 가능성 확인**
   - 수행: 사용자가 Dashboard에서 관리형 backup/PITR, 최근 시점, 복원 절차/권한을 확인하고 안전한 계정 export 및 DB backup을 보관합니다. export 파일은 민감 자료로 취급합니다.
   - 완료 조건: 복원 가능한 백업 시점과 복구 절차가 확인되고, 사용자가 확인 사실을 기록합니다.
   - 실패/중단 조건: 백업이 없거나 복원 가능성을 확인할 수 없으면 migration 적용 및 실데이터 이전을 중단합니다.

2. **실제 schema·policy·grant 읽기 전용 검토**
   - 수행: 대상 프로젝트의 `transactions`, `categories`, 새 테이블 이름들, schema ownership, columns/constraints/indexes/triggers, RLS/policies/grants, migration history를 확인합니다. service/secret 값은 복사하거나 공유하지 않습니다.
   - 완료 조건: 현재 DB 상태와 migration이 추가/중단될 지점을 사용자와 다음 작업자가 대조 가능한 체크리스트로 남깁니다.
   - 실패/중단 조건: 기존 이름/정책/constraint 충돌, 이해되지 않은 권한, 일부 선적용 흔적, migration history 불명확성이 있으면 임의 수정·재실행하지 않습니다.

3. **격리된 staging에서 migration 및 보안 검증**
   - 수행: 합성 데이터만으로 동일 migration을 적용하고 SQL 오류/rollback, anon 차단, 계정 A 본인 CRUD, 계정 B의 A 자료 차단, 기존 거래/카테고리 보존, import conflict 및 RPC atomic rollback을 검사합니다.
   - 완료 조건: 실제 PostgreSQL에서 적용 성공 및 독립 계정/RLS 테스트 결과를 기록하고, 실패 케이스에서 부분 반영이 없음을 확인합니다.
   - 실패/중단 조건: migration 오류, 비소유자/anon 접근, 기존 행 변경, transaction 부분 반영 또는 모르는 영향이 나타나면 staging에서 멈추고 운영에는 적용하지 않습니다.

4. **합성 자료로 가져오기 UX/데이터 일치 검증**
   - 수행: 기존 서버 거래/카테고리 fixture가 있는 테스트 계정에 서로 다른 PC/휴대전화 JSON을 제공하고, read-only preview, exact duplicate, 로컬/서버 conflict, `keep-server`/`use-import`, 재시도/응답 불명확 상황을 확인합니다.
   - 완료 조건: 원본 localStorage/JSON이 보존되고, 예산·정기 네 도메인만 바뀌며 거래/카테고리의 ID/행이 그대로임을 서버 전후 비교로 확인합니다.
   - 실패/중단 조건: 원본 변경, 예상 외 overwrite/skip, generation의 잘못된 거래 연결, 불명확한 결과 건수 또는 RPC 실패 후 상태 불명확이면 자동 재시도하지 않고 backup과 DB를 확인합니다.

5. **운영 적용/실데이터 이전은 별도 승인 단계**
   - 수행: 위 모든 단계가 끝난 후, 사용자가 명시적으로 승인한 경우에만 migration/production import 절차를 계획합니다. 실제 PC/휴대전화의 JSON 원본을 각각 보존합니다.
   - 완료 조건: 사용자 승인, 백업, schema/policy review, staging 결과, 변경 영향/복구 담당이 모두 기록됨.
   - 실패/중단 조건: 어느 조건이든 빠지거나 실제 충돌이 preview와 달라지면 실행을 멈춥니다. 이 문서는 운영 실행 허가가 아닙니다.

## 9. 다음 세션 시작 지침

- 먼저 이 문서 [`continuation-notes.md`](continuation-notes.md:1)와 [`cross-device-sync-plan.md`](cross-device-sync-plan.md:1)를 읽습니다.
- 문서에 없는 원격 DB 상태, migration 적용 여부, 백업 유효성, 사용자 승인, `.env.local` 값을 추측하지 않습니다. secret key/password/token을 읽거나 출력하지 않습니다.
- 요청 범위를 확인한 뒤 **한 번에 한 단계만** 수행하고, 단계 완료 조건과 결과를 남깁니다.
- 원격 SQL, migration 적용, 데이터 import, 계정/정책 변경처럼 위험한 작업 전에는 계획, 대상, 예상 영향, rollback/복구 경로를 먼저 설명하고 명시적 승인을 받습니다. 읽기 전용 점검과 변경 작업을 분리합니다.
- migration 적용 전에는 위 1–3단계를 완료하고 실제 schema/policy와 대조합니다. migration 미적용 보고를 적용 허가로 해석하지 않습니다.
