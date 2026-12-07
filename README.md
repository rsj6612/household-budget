# 바이브코딩도 아니고 그냥 AI 딸깍





## 달그림 — 개인용 달력 가계부

React 18, TypeScript, Vite로 구현한 반응형 한국어 가계부입니다. 달력·거래·월간 요약·예산·정기 거래 다섯 화면을 제공하며, 데스크톱은 왼쪽 메뉴, 모바일은 하단 탭으로 이동합니다. 루트(`/`)와 지원 페이지 주소를 History API로 처리합니다.

## 기술 스택 및 구조

- React 18 + TypeScript + Vite: SPA와 반응형 UI
- Supabase Auth + Postgres + RLS: 선택 가능한 계정 인증 및 거래 저장 경로
- Vercel 등 정적 호스팅: `dist` 산출물을 호스팅하는 배포 선택지 (이 프로젝트에서 실제 연결·배포하지 않음)

```text
src/App.tsx                   화면 셸, History API, 달력·거래·월간 요약·예산 화면
src/transactionRepository.ts  거래 CRUD와 localStorage/Supabase 저장 경계
src/budgetRepository.ts       월별 예산 localStorage 저장 경계
src/categoryBudgetRepository.ts 카테고리 예산 localStorage 저장 경계
src/fixedExpenseRepository.ts 정기 항목·발생별 생성 상태 localStorage 저장 경계
src/FixedExpenseManager.tsx   정기 거래, 미리보기와 명시적 거래 생성
src/AmountInput.tsx           금액 쉼표 표시·커서 보존·한국어 읽기 입력
src/amountFormatting.ts       금액 정규화 및 한글 읽기
src/styles.css                공통 디자인, 페이지 및 반응형 스타일
src/supabase.ts               환경 변수 기반 선택적 Supabase 클라이언트
src/*.test.ts                 계산·저장/포맷 스모크 테스트
scripts/run-tests.mjs         의존성 추가 없이 스모크 테스트 실행
supabase/schema.sql           거래·카테고리 테이블, 최소 권한 및 RLS 정책
.env.example                  Supabase 클라이언트 환경 변수 예시
```

## 요구 환경 및 명령

Node.js `^20.17.0` 또는 `>=22.9.0` 및 npm이 필요합니다. Node 20/22 LTS 사용을 권장합니다. 이 작업 환경의 Node 27 alpha는 npm에서 지원하지 않는다는 경고가 발생했습니다.

```bash
npm ci
npm run dev       # Vite 개발 서버 (개발용)
npm test          # 7개 스모크 테스트 묶음
npm run build     # TypeScript 검사 후 프로덕션 번들 생성
npm run preview   # dist 프로덕션 빌드 로컬 미리보기
```

기본 개발 서버는 Vite가 출력한 localhost 주소에서 접근합니다. 개발 서버 주소는 개발 전용이며 운영 URL이나 API 설정으로 사용하지 않습니다. 배포 산출물은 `dist/`이며, SPA 페이지 주소를 직접 열거나 새로고침해도 앱 진입 파일이 제공되도록 호스팅에서 fallback rewrite를 설정해야 합니다. 현재 Vite 설정은 기본값이며 특정 호스팅 rewrite 설정을 포함하지 않습니다.

## 환경 변수와 보안

온라인 거래/계정 저장 경로를 사용할 때만 아래 환경 변수가 필요합니다. 로컬은 `.env.local`, 호스팅은 해당 플랫폼의 환경 변수 설정에 각각 넣습니다.

```dotenv
VITE_SUPABASE_URL=<Supabase 프로젝트 URL>
VITE_SUPABASE_PUBLISHABLE_KEY=<공개 publishable key>
```

[`src/supabase.ts`](src/supabase.ts)는 URL과 공개 키가 모두 있을 때만 Supabase 클라이언트를 생성합니다. 새 프로젝트의 publishable key는 `VITE_SUPABASE_PUBLISHABLE_KEY`를 사용하며, 기존 설정 호환을 위해 `VITE_SUPABASE_ANON_KEY`도 대체 이름으로 허용합니다. 두 키 변수를 동시에 설정하지 마세요. 둘 중 하나만 설정하면 앱은 구성 오류를 보여 주고 로컬 데모 저장으로 조용히 전환하지 않습니다. `VITE_` 변수는 브라우저 번들에 포함되므로 공개 publishable 또는 anon 키만 허용됩니다. 데이터 접근은 [`supabase/schema.sql`](supabase/schema.sql)의 인증 사용자 대상 RLS 정책으로 보호해야 합니다. `service_role` 키, secret key, DB 비밀번호, SMTP 비밀번호 등 비밀 자격 증명은 브라우저 변수·소스·공개 저장소에 넣지 마세요. `.env.local`은 Git에서 제외해야 합니다. 실제 환경 변수 값은 로그/문서에 출력하지 마세요.

프로젝트 폴더에 `.git` 메타데이터가 없어 현재 Git 추적 상태나 커밋 대상 비밀 파일 여부를 확인할 수 없었습니다. 배포 전 비밀 스캔과 저장소 공개 범위 확인이 필요합니다.

## 저장 방식과 운영상 한계

저장 위치는 기능별로 다릅니다.

| 데이터 | 기본 모드 | Supabase 설정 시 |
|---|---|---|
| 거래 | 브라우저 `localStorage` (`dalgeul.demo.transactions.v1`) | 로그인 사용자 소유의 Postgres `transactions` 테이블 |
| 커스텀 카테고리 | 브라우저 `localStorage` | Postgres `categories` 테이블 |
| 월 예산·카테고리 예산 | 브라우저 `localStorage` | 여전히 브라우저 `localStorage` |
| 정기 항목·생성 예약 상태 | 브라우저 `localStorage` | 여전히 브라우저 `localStorage` |
| 글자 크기 설정 | 브라우저 `localStorage` | 브라우저별 설정 |

로컬 저장은 앱을 닫거나 브라우저를 재시작해도 같은 origin과 브라우저 프로필의 저장 공간이 유지되는 동안 남습니다. 브라우저 데이터 삭제, 프로필 변경, 기기 변경, 저장소 손상에는 취약하며 앱이 자동 백업하지 않습니다. 여러 기기에서 공유하려면 Supabase 거래/카테고리 인증 경로를 별도 구성할 수 있지만, 예산과 정기 항목은 여전히 기기별 로컬 데이터입니다. 저장 데이터 전체의 기기 간 공유·백업이 필요하다면 별도 설계와 승인 없이 운영에 사용하지 마세요.

거래와 예산·정기 계획이 서로 다른 저장 위치를 사용할 수 있으므로, Supabase를 설정했다고 앱의 모든 데이터가 동기화되는 것은 아닙니다. 기존 브라우저에만 있는 로컬 데이터를 Supabase로 자동 이관하지 않습니다. 저장소 초기화나 키 변경은 데이터를 잃게 할 수 있으므로 사용자 데이터가 있는 환경에서는 하지 마세요.

## Supabase 연결 준비 (선택)

1. 배포자가 Supabase 프로젝트 및 인증 설정을 직접 준비합니다.
2. Supabase SQL Editor에서 [`supabase/schema.sql`](supabase/schema.sql)을 검토 후 실행해 테이블·RLS·권한을 설정합니다.
3. 로컬의 무시 대상 `.env.local` 또는 호스팅 환경 변수에 위 공개 변수 둘을 설정합니다.
4. 이메일 인증 정책, 허용 도메인, 계정 생성/복구 정책을 프로젝트 요구사항에 맞춰 설정하고 같은 계정으로 PC·모바일 거래 접근을 검증합니다.
5. Supabase 설정이 없으면 앱은 로그인 없는 로컬 데모 모드입니다. 운영 데이터용 다중 기기 서비스로 오인해 사용하지 않도록 배포 화면과 안내를 점검합니다.

Supabase 프로젝트, DB 스키마 실행, 인증 도메인 설정은 이 작업에서 생성·실행하지 않았습니다.

## 모바일·PWA·백업 확인 범위

홈 화면 설치용 `public/manifest.webmanifest`, SVG 앱 아이콘, 180×180 PNG 터치 아이콘, viewport 및 플랫폼 메타데이터가 포함됩니다. 현재 서비스 워커는 없으므로 설치 후 오프라인 앱 캐시 동작을 제공하지 않습니다. 프로덕션 설치에는 HTTPS가 필요하며 브라우저/운영체제별 설치 조건이 다릅니다. iOS Safari 실기기의 홈 화면 설치/아이콘 표시 확인이 필요합니다.

설정의 로컬 JSON 백업은 이 브라우저의 localStorage 값을 그대로 내보내며, 검증 및 확인 후 복원합니다. 복원 전에 현재 값도 별도 JSON으로 다운로드합니다. 백업 파일에 없는 지원 키는 제거될 수 있으므로 경고를 확인해야 합니다. Supabase 서버에 저장된 거래는 이 파일에 포함되지 않습니다. 파일에는 민감한 재무정보가 있으므로 안전한 곳에 보관하세요. 상세 절차는 [`docs/mobile-deployment-plan.md`](docs/mobile-deployment-plan.md)를 참고합니다.

## 모바일·라우팅 확인 범위

모바일은 반응형 레이아웃으로 달력과 상세 날짜 패널, 검색 필터, 월간 요약 카드/리스트, 예산 폼, 정기 거래 카드/미리보기 및 하단 내비게이션을 제공합니다. 모달은 작은 뷰포트에서 화면 안에 제한하고, 폼 내용은 내부 세로 스크롤을 사용합니다. 실제 지원 페이지 경로는 `/`, `/transactions`, `/monthly-summary`, `/budget`, `/fixed-expenses`입니다. 임의의 경로는 앱에서 달력으로 복구합니다. 정적 호스팅에서는 해당 경로가 `index.html`로 rewrite되는지 별도로 확인해야 합니다.

## 배포 전 체크리스트 (미완료 항목 포함)

실제 호스팅 주소·계정·Supabase 환경이 제공되지 않아 배포는 하지 않았습니다. 운영 배포 전에 아래 준비가 필요합니다.

- 호스팅 계정, 프로젝트 연결, 실제 도메인 및 HTTPS 설정
- 빌드 명령 `npm run build`, 산출물 `dist`, SPA fallback rewrite 확인
- Supabase 사용 여부 결정; 사용할 경우 프로젝트 생성, SQL/RLS 검토·적용, 인증 이메일 및 Site URL/Redirect URL 등록
- 거래 외 예산·정기 항목도 기기 간 공유할지 결정; 현재는 로컬 전용이며 이관/동기화 미지원
- 배포 환경별 공개 Supabase 변수 설정 및 Preview/Production 분리
- 비밀정보 스캔, 접근 권한 및 사용자 개인정보/백업·복구 절차 마련
- 지원 모바일 기기·브라우저와 실제 주소에서 새로고침/직접 경로/로그인·저장/복구 테스트
- 운영 모니터링·오류 대응 및 계정 삭제/데이터 내보내기 정책 결정 (현재 자동 백업, CSV 내보내기, 계정 삭제 UI 미구현; localStorage JSON 백업/복원은 제공)

## 현재 기능과 한계

- 거래 검색은 날짜 범위, 항목, 유형, 텍스트 필터를 지원합니다.
- 월 예산과 카테고리 예산 계산, 정기 주간·월간·연간 미리보기 및 사용자가 승인한 거래 생성을 제공합니다.
- 정기 계획만 저장해도 거래가 자동 생성되지는 않으며, 서버 예약 실행·푸시 알림이 없습니다.
- 이메일/비밀번호 인증 경로는 Supabase 설정 시 노출됩니다. 소셜 로그인과 앱 내 비밀번호 재설정, 계정 삭제는 미구현입니다.
- 글꼴은 Google Fonts를 요청할 수 있으며 네트워크 정책상 차단되면 시스템 글꼴로 대체됩니다.

## 점검 기록

- `npm test`: 계산/저장/금액 포맷 및 JSON 백업 검증 8개 테스트 묶음 실행.
- `npm run build`: TypeScript 검사 및 Vite 프로덕션 번들 생성.
- Edge headless 브라우저에서 데스크톱·390px 모바일 뷰포트 주요 화면과 유형 선택/설정 모달을 확인했습니다. 이 확인은 에뮬레이션 뷰포트 기반이며 이번 JSON 복원 흐름 또는 실제 휴대전화 기기 검증은 아닙니다.
- 실제 호스팅 배포, 실제 도메인 접속, Supabase 운영 프로젝트 구성은 수행하지 않았습니다.
