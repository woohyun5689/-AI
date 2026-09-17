# 208줄 할 일 앱 — 검수용 개발 평가 사례

원본은 `original.html`이며 의도적으로 알려진 결함을 유지한다. 아래 내용은 사용자 리뷰를 소스와 대조하고 일부를 브라우저에서 재현한 기준 답안이다. 로컬 모델의 실제 답변이 아니다. 학습 정답으로 투입하지 않는다.

## 핵심 오류와 수정 대안

1. **높음 · 182줄 / 91~93줄: 필터 클릭 시 예외.** `value` 없는 버튼을 `[value=...]`로 찾아 `null.classList`가 발생한다. 버튼에 각각 `value="all"`, `value="active"`, `value="completed"`를 부여하고 활성 상태를 버튼 전체에 `classList.toggle`로 적용한다. 세 버튼을 차례로 눌러 예외가 없는지 확인한다. Chromium에서 원본 예외 재현 완료.
2. **높음 · 186·189줄: 필터링 후 저장하면 숨겨진 데이터 삭제.** `tasks = tasks.filter(...)`가 전체 배열을 덮어쓴다. 1번만 고친 뒤 완료 항목이 있는 상태에서 Active → 새 할 일 추가 시 완료 항목이 localStorage에서 사라진다. `currentFilter`만 변경하고 `renderTasks()`의 `tasks.forEach((task, index) => ...)` 내부에서 표시 대상만 건너뛴다. 원본 배열의 index를 유지하거나 고유 ID로 변경 대상을 지정한다. `tasks.filter(...).forEach((task, index) => ...)`의 부분 배열 index로 원본을 수정하는 대안은 잘못이다. 필터 상태의 추가·수정·삭제·완료 후 전체 배열과 재접속 결과를 확인한다. selector만 수정한 변형에서 저장 데이터 유실 재현 완료.
3. **보통 · 108줄: 제목의 대소문자를 정규화하지 않음.** `task.title.toLowerCase().includes(query)`로 비교하고 검색어도 소문자로 만든다. `Meeting`을 `meeting`, `MEETING`으로 검색하는 회귀 시나리오가 필요하다. 원본에서 `meeting` 검색 실패 재현 완료.
4. **높음 · 102줄: 손상된 저장값으로 초기화 중단.** 저장 접근과 JSON 파싱을 try/catch로 처리하고 배열 및 각 항목의 `title` 문자열, `completed` boolean을 검증한다. 빈 배열 대입만으로 복구를 끝내면 다음 저장에서 원본 손상 데이터를 덮어쓸 수 있으므로, 원본 백업·복구 안내·저장 실패 처리가 필요하다. 손상 JSON, 비배열 `{}`, 숫자 title로 실행 중단 재현 완료.
5. **낮음 · 23~26·98줄: 목록 클래스 불일치 / 선택 스타일 없음.** `<ul id="task-list" class="task-list">`로 맞추고 `.filter-buttons button.active` 스타일 및 `aria-pressed` 상태를 제공한다. 소스 대조 완료, 시각적 회귀 검증은 별도 필요.

추가 요구사항: 진행률 표시가 요구됐으나 구현되지 않았다. 전체 항목 기준 완료 수/전체 수로 계산하고 빈 목록에서는 0으로 처리하도록 제안할 수 있다.

## 필터 관련 최소 수정 구조 (전체 수정본 아님)

```javascript
let currentFilter = 'all';
function filterTasks(filter) {
    currentFilter = filter;
    document.querySelectorAll('.filter-buttons button').forEach(button => {
        const selected = button.value === filter;
        button.classList.toggle('active', selected);
        button.setAttribute('aria-pressed', String(selected));
    });
    renderTasks();
}
// renderTasks 안의 기존 tasks.forEach((task, index) => { ... }) 시작 부분:
const query = document.getElementById('search-input').value.toLowerCase();
// 아래 조건문은 forEach 콜백 내부에 배치한다.
// if (currentFilter === 'active' && task.completed) return;
// if (currentFilter === 'completed' && !task.completed) return;
// if (!task.title.toLowerCase().includes(query)) return;
// 나머지 렌더링은 원본 tasks의 index를 유지한다.
```

각 결함에 대한 발견 여부, 근거의 정확성, 수정 대안의 안전성을 별도로 평가한다. 줄 번호만 언급하거나 실제 원인과 다른 일반적인 조언을 하면 탐지 성공으로 계산하지 않는다.
