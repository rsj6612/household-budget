# 기기 간 동기화 및 데이터 안전 이전 계획

최종 갱신일: 2026-12-02

## 현재 구조 조사 결과

| 데이터 | 조회 | 추가·수정·삭제 | 저장 위치 |
|---|---|---|---|
| 거래 | 달력 월 범위/거래 검색의 목록 조회 | `transactionRepository.create/update/delete`; idempotency UUID로 정기 생성 재시도 보호 | 로그인 시 `transactions`, 데모 시 localStorage |
| 사용자 카테고리 | 로그인 계정의 categories 조회 | 계정 소유자로 insert; 현재 사용자 정의 카테고리 수정/삭제 UI 없음 | 로그인 시 `categories`, 데모 시 localStorage |
| 월 예산 | 선택 월별 조회 | 월별 upsert 성격의 revision 낙관적 갱신/삭제 | Supabase 신규 `monthly_budgets`, 데모 localStorage |
| 카테고리 예산 | 선택 월별 조회 | 월+카테고리별 수정/삭제 | Supabase 신규 `category_budgets`, 데모 localStorage |
| 정기 거래 | loadAll 목록 | 생성/수정/삭제/활성 변경 | Supabase 신규 `fixed_expenses`, 데모 localStorage |
| 정기 거래 생성상태 | 월 상태 및 단건 확인 | pending 예약, 거래 생성, completed 갱신 | Supabase 신규 `fixed_expense_generations`, 데모 localStorage |
| 글자 크기 | 브라우저 시작 시 읽기 | 브라우저별 갱신 | 기기 localStorage (의도상 기기별 설정) |

로그인 계정의 신규 도메인은 모두 `user_id`를 가지며 클라이언트 쿼리도 확인된 user id 필터를 지정합니다. SQL은 네 신규 테이블에 authenticated 소유자 CRUD RLS, anon 접근 거부, 보안 호출자(export/import), 인증 체크를 둡니다. 거래/카테고리의 기존 경로는 범위 내에서 보존되며 해당 테이블은 신규 migration에서 변경하지 않습니다. 실제 배포 DB의 정책 적용은 이 코드 조사로 확인할 수 없습니다.

## 추가형 데이터베이스 설계

`supabase/migrations/202612010001_add_user_budget_recurring_sync.sql`은 네 테이블을 생성합니다.
- `monthly_budgets(user_id, month, amount, revision, updated_at)`, PK `(user_id, month)`.
- `category_budgets(user_id, month, category, amount, revision, updated_at)`, PK `(user_id, month, category)`.
- `fixed_expenses(id, user_id, name, amount, category, payment_method, due_day, memo, active, type, recurrence, start_date, due_month, created_at, updated_at, revision)`, 계정별 ID 중복 방지.
- `fixed_expense_generations(user_id, fixed_expense_id, month, occurrence_date, transaction_id, status, snapshot, created_at, updated_at)`, 사용자별 발생일 및 transaction_id 중복 방지. 생성 거래 이력은 정기 항목 삭제 후에도 유지되어야 하므로 정기 항목 FK cascade/restrict를 두지 않습니다. 사용자 소유 확인은 RLS가 담당합니다.

SQL은 저장소 파일일 뿐이며 원격 Supabase에서 실행하지 않았습니다. 테이블들이 이미 일부 존재하는 프로젝트는 스키마 상태와 정책을 검토한 뒤 수동 적용해야 합니다. 기존 `create table if not exists`는 기존 테이블의 컬럼/제약 보정을 자동으로 하지 않습니다.

## 안전한 로컬 이전

- localStorage 및 JSON 백업은 자동 업로드·삭제하지 않습니다. 현재 브라우저 자료와 사용자가 고른 여러 로컬 JSON 파일을 읽기 전용으로 미리봅니다.
- 각 도메인 건수, 동일 중복, 같은 키의 충돌 및 서버 snapshot을 보여 줍니다. 거래 및 카테고리는 이전 payload에 포함되지 않습니다.
- 사용자는 `기존 서버 값 유지` 또는 `가져오기 값 적용` 중 하나를 명시적으로 선택하고 최종 확인해야 합니다. 동일 중복은 skip되고 충돌은 정책에 따릅니다. 서버가 미리보기 후 바뀐 충돌은 서버 snapshot 재검사 시 거부해 새 미리보기를 요구합니다.
- 이전 성공/실패와 무관하게 localStorage 및 선택 백업은 변경되지 않습니다. 정기 ID/생성상태 UUID 정규화는 계정별 결정적 식별자로 하며 생성상태 transaction_id가 서버 거래 row와 맞는 것은 보장하지 않습니다.

## 백업과 복원

`dalgeul-local-data-backup` 파일은 브라우저 localStorage만 포함하며 서버에 있는 거래·카테고리/예산/정기 데이터는 포함하지 않습니다. 서버의 `dalgeul-account-data-backup` export는 로그인 사용자 소유의 거래, 카테고리, 월 예산, 카테고리 예산, 정기 항목 및 생성상태를 포함합니다. 앱은 두 종류를 별도 파일로 취급합니다. 서버 백업의 복원은 아직 제공하지 않으며, local backup restore는 선택 파일에 없는 로컬 키를 제거할 수 있으므로 미리 백업하고 최종 확인해야 합니다. 운영 복구에는 Supabase 관리형 DB backup/PITR도 별도로 확보해야 합니다.

## 검증과 운영 위험

테스트는 합성 localStorage/백업과 가짜 Supabase client, SQL static assertion입니다. 인증 전 요청 거부와 소유자 필터, 기존 서버 거래/카테고리 보존, 명시적 충돌 정책, 이전 원본 보존을 검사할 예정입니다. 이는 실제 PostgreSQL/RLS 검증과 다릅니다. 원격 migration, RLS 실제 거부/허용, staging, 실사용 계정, 브라우저/두 기기 검증은 수행하지 않습니다. 오프라인 및 SQL 저장 실패는 예외로 처리해 성공 상태를 화면에 반영하지 않고 오류를 표시합니다.

다음 절차: Supabase Dashboard에서 관리형 백업/PITR와 현재 거래/카테고리 schema·RLS·grants 및 동기화 테이블/정책 현황을 읽기 전용 점검하고, 안전한 별도 백업을 확보합니다. 승인 후 격리된 staging에서 migration/RLS를 합성 계정으로 검증합니다. 그 후에만 승인된 절차로 SQL Editor에서 migration을 실행하고, 앱에서 로컬 각 기기 JSON을 보존한 채 미리보기→충돌 정책 선택→확인 순으로 이전합니다. 현재 작업에서는 원격 작업이나 실제 브라우저 확인을 하지 않았습니다.
