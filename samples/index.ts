import type { Plan, SourceFile } from '../shared/schema.js';
export type Sample = {
  id: string;
  name: string;
  description: string;
  requirements: string;
  plan: Plan;
  bug: SourceFile[];
  fixed: SourceFile[];
  fixExplanation: string;
};
const style = `body{font-family:system-ui,sans-serif;background:#f1f5f9;color:#172033;margin:0;padding:48px}main{max-width:560px;background:white;margin:auto;padding:32px;border-radius:16px;box-shadow:0 6px 25px #0f172a10}h1{margin-top:0}label{display:block;margin:20px 0 8px}input{box-sizing:border-box;width:100%;padding:12px;border:1px solid #cbd5e1;border-radius:6px;font:inherit}button{margin-top:12px;padding:12px 24px;background:#2563eb;color:white;border:0;border-radius:6px;font:inherit}li{padding:12px 0} [role=alert]{color:#be123c}`;
const files = (title: string, body: string, js: string): SourceFile[] => [
  {
    path: 'index.html',
    content: `<!doctype html>\n<html lang="ko">\n<head><meta charset="UTF-8"><title>${title}</title><link rel="stylesheet" href="style.css"></head>\n<body><main><h1>${title}</h1>\n${body}\n</main><script src="app.js"></script></body>\n</html>`,
  },
  { path: 'style.css', content: style },
  { path: 'app.js', content: js },
];
const memoBody =
  '<label for="memo">메모 내용</label>\n<input id="memo" autocomplete="off"><button id="save">저장</button>\n<ul data-testid="memo-list"></ul>';
const memoJs = (fixed: boolean) =>
  `const input = document.querySelector('#memo');\nconst list = document.querySelector('[data-testid="memo-list"]');\nlet memos = ${fixed ? "JSON.parse(localStorage.getItem('memos') || '[]')" : '[]'};\nfunction render() {\n  list.replaceChildren();\n  memos.forEach(text => {\n    const li = document.createElement('li');\n    li.textContent = text;\n    list.append(li);\n  });\n}\ndocument.querySelector('#save').addEventListener('click', () => {\n  const text = input.value.trim();\n  if (!text) return;\n  memos.push(text);\n${fixed ? "  localStorage.setItem('memos', JSON.stringify(memos));\n" : ''}  input.value = '';\n  render();\n});\nrender();\n`;
const memoReq = [
  '메모를 저장하면 목록에 표시된다.',
  '새로고침해도 저장한 메모가 남는다.',
  '빈 문자열과 공백만 있는 메모는 저장되지 않는다.',
];
const baseMemo = [
  { op: 'openApp' },
  { op: 'fill', target: { by: 'label', value: '메모 내용' }, value: '테스트 메모' },
  { op: 'click', target: { by: 'role', role: 'button', name: '저장' } },
  {
    op: 'assertText',
    target: { by: 'testId', value: 'memo-list' },
    value: '테스트 메모',
    match: 'contains',
  },
] as const;
const reqs = (lines: string[]) =>
  lines.map((source, i) => ({
    id: `REQ-00${i + 1}`,
    source,
    behavior: source,
    status: 'testable' as const,
    reason: '',
    questions: [],
  }));
const memoPlan: Plan = {
  requirements: reqs(memoReq),
  tests: [
    {
      testId: 'TEST-001',
      requirementId: 'REQ-001',
      title: '저장한 메모가 목록에 표시됨',
      preconditions: ['fresh_context'],
      inputs: ['테스트 메모'],
      expected: '목록에 테스트 메모가 포함됨',
      steps: [...baseMemo],
    },
    {
      testId: 'TEST-002',
      requirementId: 'REQ-002',
      title: '새로고침 후 메모 유지',
      preconditions: ['fresh_context'],
      inputs: ['테스트 메모'],
      expected: '새로고침한 뒤에도 테스트 메모가 포함됨',
      steps: [...baseMemo, { op: 'reload' }, baseMemo[3]],
    },
    {
      testId: 'TEST-003',
      requirementId: 'REQ-003',
      title: '빈 메모와 공백 메모 저장 방지',
      preconditions: ['fresh_context'],
      inputs: ['', '   '],
      expected: '목록의 항목 수가 0개',
      steps: [
        { op: 'openApp' },
        { op: 'click', target: { by: 'role', role: 'button', name: '저장' } },
        {
          op: 'assertCount',
          target: { by: 'css', value: '[data-testid="memo-list"] li' },
          value: 0,
        },
        { op: 'fill', target: { by: 'label', value: '메모 내용' }, value: '   ' },
        { op: 'click', target: { by: 'role', role: 'button', name: '저장' } },
        {
          op: 'assertCount',
          target: { by: 'css', value: '[data-testid="memo-list"] li' },
          value: 0,
        },
      ],
    },
  ],
};
const cartReq = ['단가 1,000원인 상품의 수량을 3으로 바꾸면 합계가 3,000원이 된다.'];
const formReq = ['공백만 입력하면 제출 결과가 생성되지 않고 오류 메시지가 보인다.'];
export const samples: Sample[] = [
  {
    id: 'memo',
    name: '메모장',
    description: '저장 · 새로고침 · 빈 입력',
    requirements: memoReq.join('\n'),
    plan: memoPlan,
    bug: files('작은 메모장', memoBody, memoJs(false)),
    fixed: files('작은 메모장', memoBody, memoJs(true)),
    fixExplanation:
      '내장 수정 예시: localStorage에 저장하고 시작할 때 복원합니다. AI가 생성한 수정안이 아닙니다.',
  },
  {
    id: 'cart',
    name: '장바구니',
    description: '수량 변경 · 합계 계산',
    requirements: cartReq[0],
    plan: {
      requirements: reqs(cartReq),
      tests: [
        {
          testId: 'TEST-001',
          requirementId: 'REQ-001',
          title: '수량 3개의 합계 확인',
          preconditions: ['fresh_context'],
          inputs: ['3'],
          expected: '합계가 3,000원',
          steps: [
            { op: 'openApp' },
            { op: 'fill', target: { by: 'label', value: '수량' }, value: '3' },
            {
              op: 'assertText',
              target: { by: 'testId', value: 'total' },
              value: '3,000원',
              match: 'exact',
            },
          ],
        },
      ],
    },
    ...(Object.fromEntries(
      ['bug', 'fixed'].map((v) => [
        v,
        files(
          '장바구니',
          '<p>노트 · 단가 1,000원</p><label for="qty">수량</label><input id="qty" type="number" value="1"><p>합계 <strong data-testid="total">1,000원</strong></p>',
          `const qty = document.querySelector('#qty');\nqty.addEventListener('input', () => {\n${v === 'fixed' ? "  document.querySelector('[data-testid=total]').textContent = (Number(qty.value) * 1000).toLocaleString('ko-KR') + '원';" : '  // 수량만 변경됩니다.'}\n});`,
        ),
      ]),
    ) as { bug: SourceFile[]; fixed: SourceFile[] }),
    fixExplanation: '내장 수정 예시: 수량 입력 이벤트에서 단가 × 수량으로 합계를 다시 계산합니다.',
  },
  {
    id: 'form',
    name: '입력 폼',
    description: '공백 검증 · 오류 표시',
    requirements: formReq[0],
    plan: {
      requirements: reqs(formReq),
      tests: [
        {
          testId: 'TEST-001',
          requirementId: 'REQ-001',
          title: '공백 제출 시 오류 표시',
          preconditions: ['fresh_context'],
          inputs: ['   '],
          expected: '오류 메시지가 보이고 제출 결과가 비어 있음',
          steps: [
            { op: 'openApp' },
            { op: 'fill', target: { by: 'label', value: '이름' }, value: '   ' },
            { op: 'click', target: { by: 'role', role: 'button', name: '제출' } },
            { op: 'assertVisible', target: { by: 'role', role: 'alert', name: '입력 오류' } },
            {
              op: 'assertText',
              target: { by: 'testId', value: 'result' },
              value: '',
              match: 'exact',
            },
          ],
        },
      ],
    },
    ...(Object.fromEntries(
      ['bug', 'fixed'].map((v) => [
        v,
        files(
          '이름 입력',
          '<label for="name">이름</label><input id="name"><button id="submit">제출</button><p role="alert" aria-label="입력 오류" hidden>이름을 입력하세요.</p><p data-testid="result"></p>',
          `document.querySelector('#submit').addEventListener('click', () => {\n  const value = document.querySelector('#name').value${v === 'fixed' ? '.trim()' : ''};\n  document.querySelector('[role=alert]').hidden = Boolean(value);\n  document.querySelector('[data-testid=result]').textContent = value ? '제출 완료: ' + value : '';\n});`,
        ),
      ]),
    ) as { bug: SourceFile[]; fixed: SourceFile[] }),
    fixExplanation: '내장 수정 예시: trim()한 입력값으로 제출 여부를 검사합니다.',
  },
];
