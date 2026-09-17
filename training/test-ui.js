const $ = (id) => document.getElementById(id);
const examples = {
  sum: 'function add(a, b) {\n  return a - b;\n}',
  empty: 'function isValidName(name) {\n  return name.length > 0;\n}',
};
let running = false;
let healthy = false;
let activeCheckpoint = '';
function updateCount() {
  $('line-count').textContent = `${$('code').value ? $('code').value.replace(/(?:\r\n|\r|\n)$/, '').split(/\r\n|\r|\n/).length : 0}줄 · ${$('code').value.length.toLocaleString()}자`;
}
$('code').addEventListener('input', updateCount);
document.querySelectorAll('[data-example]').forEach((button) => {
  button.addEventListener('click', async () => {
    if (running) return;
    try {
      let code = examples[button.dataset.example];
      if (button.dataset.example === 'long') {
        const response = await fetch('/examples/task-manager.html');
        if (!response.ok) throw new Error('예제를 불러오지 못했습니다.');
        code = await response.text();
      }
      $('code').value = code;
      $('instruction').value = button.dataset.example === 'sum'
        ? '두 숫자의 합을 반환해야 합니다. 오류와 수정 대안을 설명해 주세요.'
        : button.dataset.example === 'empty'
          ? '이름은 문자열이며, 빈 문자열과 공백만 있는 이름은 유효하지 않아야 합니다.'
          : '할 일 추가·수정·삭제·완료, 상태 필터, 제목 검색, 진행률, 새로고침 후 복원이 필요합니다. 실행 오류와 데이터 유실을 우선 검토해 주세요.';
      updateCount();
    } catch (error) { $('message').textContent = error.message; }
  });
});
async function health() {
  try {
    const response = await fetch('/api/health');
    if (!response.ok) throw new Error('health');
    const data = await response.json();
    activeCheckpoint = data.checkpoint;
    $('checkpoint').textContent = `${activeCheckpoint} · ${data.adapter_task === 'generation' ? '코드 생성용' : '코드 수정용'}`;
    $('limits').textContent = `입력 ${data.input_limit.toLocaleString()}토큰 · 답변 ${data.output_limit.toLocaleString()}토큰 · 제한 ${data.time_limit}초. 초과 입력은 자르지 않고 안내합니다.`;
    healthy = data.phase === 'ready' && data.task === 'review';
    $('status').textContent = data.task === 'review' ? data.message : '검토 서버로 다시 시작해야 합니다.';
    $('generate').disabled = !healthy || running || data.busy;
    if (!running) $('generate').textContent = data.busy ? '다른 검토 진행 중…' : healthy ? '오류와 수정 대안 검토 →' : '모델 준비 중…';
  } catch {
    healthy = false;
    $('status').textContent = '테스트 서버에 연결할 수 없습니다.';
    $('generate').disabled = true;
  }
}
$('generate').addEventListener('click', async () => {
  if (running || !healthy) return;
  if (!$('code').value.trim()) { $('message').textContent = '검토할 코드를 먼저 입력하세요.'; $('code').focus(); return; }
  running = true;
  $('generate').disabled = true;
  $('copy').disabled = true;
  $('message').textContent = '';
  const mode = document.querySelector('input[name=mode]:checked').value;
  const start = Date.now();
  $('meta').textContent = mode === 'base' ? '기반 모델 · 검토 지침 적용' : `기존 어댑터 비교 · ${activeCheckpoint}`;
  $('output').textContent = '코드의 오류와 수정 대안을 검토하고 있습니다…';
  const timer = setInterval(() => { $('generate').textContent = `검토 중… ${Math.floor((Date.now() - start) / 1000)}초`; }, 500);
  try {
    const response = await fetch('/api/review', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-CodeCheck-Test': '1' },
      body: JSON.stringify({ code: $('code').value, instruction: $('instruction').value, mode }) });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || '검토에 실패했습니다.');
    $('output').textContent = data.text || '(빈 답변)';
    $('meta').textContent = `${data.mode === 'base' ? '기반 모델' : '기존 어댑터 비교'} · ${data.seconds}초 · 입력 ${data.input_tokens} / 답변 ${data.output_tokens}토큰`;
    $('message').textContent = data.limited ? '길이 또는 시간 한도에 도달해 검토가 불완전할 수 있습니다. 코드와 테스트는 실행하지 않았습니다.' : '정적 검토 답변입니다. 코드와 테스트는 실행하지 않았습니다.';
    $('copy').disabled = !data.text;
  } catch (error) {
    $('output').textContent = '검토 결과를 받지 못했습니다.';
    $('message').textContent = error.message;
  } finally { clearInterval(timer); running = false; await health(); }
});
$('copy').addEventListener('click', async () => {
  try { await navigator.clipboard.writeText($('output').textContent); $('message').textContent = '검토 결과를 복사했습니다.'; }
  catch { $('message').textContent = '결과 텍스트를 선택해 직접 복사해 주세요.'; }
});
updateCount();
health();
setInterval(health, 2500);
