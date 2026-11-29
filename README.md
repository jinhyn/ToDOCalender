# ToDOCalender

> **연속 일정의 시간·좌표 데이터를 기반으로 Kakao Mobility 길찾기 API와 연동해 이동 가능 여부 판단 · 권장 출발시각 안내 · 서버 수준 멀티테넌트 격리 · 원자적 다중 저장을 구현한 Full-Stack 캘린더 서비스**

## Live Demo
- **Frontend (Vercel):** https://to-do-calender.vercel.app
- **Backend API (Render):** https://todo-calendar-api-enw3.onrender.com
- **제품화 · 보안 · QA 문서:** [`docs/PRODUCTIZATION.md`](docs/PRODUCTIZATION.md) · [`docs/PRIVACY.md`](docs/PRIVACY.md) · [`docs/RELEASE_QA_CHECKLIST.md`](docs/RELEASE_QA_CHECKLIST.md) · [`docs/USER_TEST_PLAN.md`](docs/USER_TEST_PLAN.md)

> Render Free 인스턴스는 일정 시간 요청이 없으면 sleep 상태가 되어 첫 요청이 수 초 지연될 수 있습니다.

---

## 1. 프로젝트 목표 및 Tech Stack

### 핵심 엔지니어링 목표
1. **시간·장소 기반 이동 판단 엔진:** 연속 일정 간 이동 가능 시간과 Kakao Mobility 예상 소요시간을 비교해 **일반 이동 계획(`plans`)**과 **부족 경고(`warnings`)**를 분리 산출하고 권장 출발시각 안내
2. **외부 API 보안·비용 통제:** REST API Key 보호를 위한 백엔드 프록시 분리 + 향후 7일 Horizon·과거/겹침/동일좌표 사전 필터링
3. **서버 수준 데이터 무결성 및 격리:** 인증 사용자 기준 QuerySet/Serializer 소유권 차단, 다건 작업(카테고리 순서 변경·반복 일정·ICS 일괄 등록)의 DB 트랜잭션 원자성 보장
4. **프로덕션 운영 안정성:** Fail-fast 보안 설정(`settings.py`), IaC(`render.yaml`) 기반 배포, SDK/네트워크 장애 복구 및 비식별 집계 로깅

### Tech Stack
| Layer | Stack & Versions |
| --- | --- |
| **Frontend** | React 18.2, Vite 8.2, FullCalendar 6.1 (`daygrid`/`timegrid`/`interaction`), Axios 1.20, `react-select`, Kakao Login & Maps JS SDK |
| **Backend** | Python 3.12, Django 5.2, Django REST Framework 3.18, `django-cors-headers`, Gunicorn 23, WhiteNoise 6.12 |
| **Database** | PostgreSQL (`psycopg2-binary`, `dj-database-url`, `conn_max_age=600`, SSL), 로컬 개발용 SQLite fallback |
| **External API** | Kakao OAuth (`/v2/user/me`), Kakao Maps JS SDK (`services`), Kakao Mobility (`v1/directions`, `v1/future/directions`) |
| **Infra / CI** | Vercel, Render (`render.yaml` Blueprint), GitHub Actions CI, Django Test Runner (27), `node --test` (6) |

---

## 2. 시스템 아키텍처 & 데이터 모델

### 전체 아키텍처
```mermaid
flowchart LR
    subgraph Client["Frontend (Vercel · React + Vite)"]
        UI["CalendarDisplay / TaskPopup / Dashboard"]
        AuthHook["useKakaoAuth + kakaoSdk.js"]
        MapHook["useKakaoMap (Debounce 250ms)"]
        Axios["Axios Interceptor (Bearer + 401/403 Event)"]
    end

    subgraph Server["Backend (Render · Gunicorn + Django DRF)"]
        Auth["KakaoTokenAuthentication"]
        Views["ViewSets (Task / Category / Favorite / Account)"]
        Serializers["Serializers (Ownership & Coord Validation)"]
        Travel["travel.py (7d Horizon · Overlap · Future API)"]
    end

    subgraph External["External & Persistence"]
        PG[("PostgreSQL (SSL)")]
        KakaoOAuth["Kakao API (/v2/user/me)"]
        KakaoMaps["Kakao Maps JS SDK"]
        KakaoNavi["Kakao Mobility API"]
    end

    UI --> AuthHook & MapHook & Axios
    MapHook --> KakaoMaps
    AuthHook --> KakaoOAuth
    Axios -->|"HTTPS REST + Bearer Token"| Auth
    Auth -->|"Token Verify"| KakaoOAuth
    Auth --> Views --> Serializers --> PG
    Views --> Travel -->|"KakaoAK REST Key"| KakaoNavi
```

### ERD 및 DB 제약 설계 (`backend/myserver/todo/models.py`)
```mermaid
erDiagram
    User ||--o{ Category : "CASCADE"
    User ||--o{ Task : "CASCADE"
    User ||--o{ FavoriteLocation : "CASCADE"
    Category ||--o{ Task : "SET_NULL"

    Category {
        bigint id PK
        bigint user_id FK
        varchar name "UniqueConstraint(user, name)"
        varchar color "#RRGGBB"
        int order "ordering=['order','id']"
    }
    Task {
        bigint id PK
        bigint user_id FK
        bigint category_id FK "nullable, SET_NULL"
        varchar title
        datetime date
        datetime end "nullable"
        varchar location "JSON string {lat,lng}"
        varchar location_name "human-readable"
    }
    FavoriteLocation {
        bigint id PK
        bigint user_id FK
        varchar name "UniqueConstraint(user, name)"
        varchar location "JSON string {lat,lng}"
        varchar address
        datetime created_at
    }
```

- **복합 Unique 제약:** `UniqueConstraint(fields=["user", "name"])`로 전역 중복이 아닌 사용자별 이름 중복만 차단
- **삭제 전파 분리:** `Category → Task`는 `SET_NULL`(카테고리 삭제 시 일정 보존), `User → *`는 `CASCADE`(`DELETE /api/account/` 시 소유 데이터 일괄 삭제)
- **좌표·장소명 분리:** `location`(연산용 좌표)과 `location_name`(사용자 표시명)을 분리해 장소 이름만 수정해도 길찾기 좌표 유지

---

## 3. REST API 설계 (`todo/urls.py`, `todo/views.py`)

| Method | Endpoint | 역할 | 핵심 구현 포인트 |
| --- | --- | --- | --- |
| `GET/POST/PUT/PATCH/DELETE` | `/api/tasks/` (`?q=`) | 일정 CRUD 및 통합 검색 | `filter(user=request.user).select_related("category")` N+1 방지, 제목·장소명·카테고리명 `Q` 검색 |
| `POST` | `/api/tasks/recurring/` | 반복 일정 생성 (2~30회) | `transaction.atomic()`, `_shift_month()` 월말 날짜 보정(1/31 → 2/28·29) |
| `POST` | `/api/tasks/bulk/` | ICS 일괄 가져오기 (최대 100건) | 전체 `is_valid()` 선검증 후 오류 시 `{"index", "errors"}` 400 거절, All-or-Nothing 저장 |
| `GET` | `/api/tasks/travel-warnings/` | 이동 계획·경고 산출 | 검색어(`q`)와 무관하게 전체 일정 시간순 정렬, `{"plans", "warnings"}` 반환 |
| `GET/POST/PATCH/DELETE` | `/api/categories/` | 카테고리 CRUD | Hex 색상 검증, `order = last.order + 1` 자동 부여 |
| `PATCH` | `/api/categories/reorder/` | 카테고리 순서 일괄 변경 | 5단계 입력·소유권·전체집합 검증 후 `transaction.atomic()` + `bulk_update` |
| `GET/POST/PATCH/DELETE` | `/api/favorite-locations/` | 즐겨찾는 장소 CRUD | 사용자 격리 + `JSONField` 위·경도 범위(`-90~90`, `-180~180`) 검증 |
| `GET/DELETE` | `/api/account/` | 카운트 조회 / 앱 데이터 삭제 | `user.delete()` → `CASCADE` 일괄 정리 |

---

## 4. 핵심 아키텍처 의사결정 (Why This Design?)

| 설계 영역 | 선택한 방식 | 대안 대비 선택 이유 |
| --- | --- | --- |
| **Kakao API 책임 분리** | Maps(프론트 JS SDK) / Mobility(백엔드 프록시) | 프론트 직접 호출 시 REST API Key 노출과 UI-도메인 결합 방지 (`todo/travel.py`) |
| **이동 계획(`plans`) vs 경고(`warnings`) 분리** | 단일 계산(`calculate_travel_plans`) 후 `requires_attention` 파생 | 이동 여유가 충분한 정상 일정에도 권장 출발시각·브라우저 알림을 중복 API 호출 없이 제공 |
| **인증 만료 전파** | Axios 인터셉터 → `kakao-auth-required` DOM 이벤트 → `useKakaoAuth` | Axios 모듈과 React 훅 간 순환 의존성 차단 및 단위 테스트 독립화 (`authRequired.js`) |
| **SDK 동시 로드 제어** | `sdkPromises = new Map()` 싱글턴 + 실패 시 DOM·캐시 제거 | 중복 `<script>` 삽입 방지 및 네트워크 오류 후 재시도 보장 (`kakaoSdk.js`) |
| **프로덕션 Fail-Fast 보안** | `DEBUG=False` 시 기본 `SECRET_KEY`·`DATABASE_URL` 누락 차단 | 잘못된 시크릿·SQLite 운영 배포를 부팅 시점에 즉시 차단 (`myserver/settings.py`) |

---

## 5. 코드 기반 트러블슈팅 사례

### 1) 외부 길찾기 API 과다 호출 및 무의미한 과거 경고 (`todo/travel.py`)
- **원인:** 이미 지난 일정·겹치는 일정·같은 장소·먼 미래 일정까지 모두 Kakao Mobility API를 호출해 쿼터 소모와 경고 피로도 발생.
- **해결:** `TRAVEL_PLAN_HORIZON_DAYS = 7` 및 과거 일정 필터링, `gap_seconds < 0` 시 외부 호출 없이 `reason: "overlap"` 즉시 반환, 동일 좌표 스킵, 미래 일정은 `v1/future/directions`에 KST 출발시각 전달.

### 2) 다중 사용자 IDOR 취약점 및 타인 카테고리 주입 차단 (`todo/serializers.py`, `todo/views.py`)
- **원인:** 프론트 필터링만으로는 ID 직접 요청을 막을 수 없고, DRF Serializer 기본 FK queryset이 전체 테이블에 열려 있음.
- **해결:** 전 ViewSet `get_queryset()` 소유자 필터링 + `TaskSerializer.category` 기본 queryset을 `Category.objects.none()`으로 닫고 `__init__`에서 인증 사용자 소유 카테고리만 동적 허용.

### 3) 다건 저장 부분 실패 및 CI 좌표 400 회귀 (`todo/views.py`, `todo/serializers.py`)
- **원인:** 프론트 단건 반복 POST 시 중간 실패로 부분 저장 위험 존재 + DB `CharField`(JSON 문자열)와 API JSON 객체(`{lat, lng}`) 계약 불일치.
- **해결:** `reorder`/`recurring`/`bulk` 모두 `transaction.atomic()` 원자 처리, `JSONField` 입력 검증·위경도 범위 체크·`to_representation` 변환 분리, 프론트 낙관적 업데이트 실패 시 롤백(`App.jsx`).

### 4) 위치정보 로그 노출 및 프로덕션 배포 장애 (`settings.py`, `render.yaml`, `uiFeedback.js`)
- **해결:** 서버 로그에서 일정 제목·장소·좌표를 제거하고 `task_count`/`plan_count`/`warning_count`만 기록(`docs/PRIVACY.md`), Render 배포 시 발생한 `ALLOWED_HOSTS`/`CORS_ALLOWED_ORIGINS`/`dj-database-url` 오류를 추적해 `render.yaml` IaC로 표준화, 카카오 콘솔 `KOE009`/`KOE006` 도메인 설정 오류 안내 추가.

---

## 6. 로컬 실행 및 테스트 · CI

### Backend
```powershell
cd backend
pip install -r requirements.txt
cd myserver
python manage.py migrate
python manage.py test
python manage.py runserver
```

### Frontend
```powershell
cd frontend
npm ci
npm test
npm run build
npm run dev
```

### 테스트 & CI 현황
- **Backend (`python manage.py test`):** 5개 파일 **27개 테스트** (사용자 격리, IDOR 차단, reorder·recurring·bulk 원자성, 7일 Horizon·과거/동일좌표 필터링, 프로덕션 `SECRET_KEY` fail-fast)
- **Frontend (`npm test`):** 2개 파일 **6개 테스트** (`authRequired.test.js`, `kakaoSdk.test.js`)
- **GitHub Actions CI (`.github/workflows/ci.yml`):** Backend `check`·`test` 및 Frontend `npm ci`·`npm run build` 자동 검증

---

## 7. 기술 부채 및 향후 고도화 계획
1. **인증 외부 호출 병목 (`todo/authentication.py`):** 매 요청 `kapi.kakao.com/v2/user/me` 동기 호출 → 자체 단기 JWT/세션 발급 또는 토큰 해시 기반 짧은 TTL 캐싱 도입.
2. **길찾기 결과 캐싱 및 부분 실패 가시성 (`todo/travel.py`):** 동일 `(origin, destination, departure_bucket)` 캐싱 + API 실패 시 `partial_failure` 플래그로 UI 안내 추가.
3. **프론트엔드 번들 최적화 (`frontend/package.json`):** 미사용 UI 의존성(`@mui/material`, `react-datepicker` 등) 정리 및 FullCalendar 코드 스플리팅.
4. **제품 확장:** 백그라운드 Web Push 알림(현재는 웹앱 오픈 시 `setTimeout` 알림만 지원), ICS `RRULE`/`TZID` 지원, 모바일 터치 카테고리 정렬, 공통 Toast/Modal 통일, 초기 10~30명 실사용자 테스트([`docs/USER_TEST_PLAN.md`](docs/USER_TEST_PLAN.md)).
