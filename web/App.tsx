import { useEffect, useRef, useState } from 'react';
import CodeMirror from '@uiw/react-codemirror';
import { html } from '@codemirror/lang-html';
import { css } from '@codemirror/lang-css';
import { javascript } from '@codemirror/lang-javascript';
import {
  ArrowRight,
  ArrowUpRight,
  Check,
  CheckCheck,
  CircleAlert,
  CircleCheck,
  CircleX,
  Clock3,
  Code2,
  FileCode2,
  Files,
  FlaskConical,
  GitCompareArrows,
  History,
  Layers3,
  LoaderCircle,
  LockKeyhole,
  Play,
  Plus,
  Save,
  ShieldCheck,
  Sparkles,
  Square,
  Terminal,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { api } from './api';
import {
  statusLabels,
  EMPTY_PLAN_MESSAGE,
  summary,
  type PlanRecord,
  type Revision,
  type Run,
  type SessionData,
  type SourceFile,
  type Status,
  type TestResult,
} from '../shared/schema';
import type { Sample } from '../samples';
import type { Explanation } from '../server/ai';
type Health = {
  appMode: string;
  aiMode: string;
  aiAvailable: boolean;
  aiReason: string;
  browser: boolean;
  custom: boolean;
  customReason: string;
  limits: { files: number; bytes: number };
};
type Comparison = {
  testId: string;
  title: string;
  before: Status;
  after: Status;
  change: string;
}[];
const icons = { passed: CircleCheck, failed: CircleX, inconclusive: CircleAlert, not_run: Clock3 };
function Badge({ status }: { status: Status }) {
  const Icon = icons[status];
  return (
    <span className={`badge ${status}`}>
      <Icon size={13} />
      {statusLabels[status]}
    </span>
  );
}
const display = (value: unknown) =>
  typeof value === 'string' ? (value === '' ? '(빈 문자열)' : value) : JSON.stringify(value);
export default function App() {
  const [health, setHealth] = useState<Health>();
  const [samples, setSamples] = useState<Sample[]>([]);
  const [session, setSession] = useState<SessionData>();
  const [started, setStarted] = useState(false);
  const [sampleId, setSampleId] = useState('memo');
  const [files, setFiles] = useState<SourceFile[]>([]);
  const [activeFile, setActiveFile] = useState('index.html');
  const [requirements, setRequirements] = useState('');
  const [revision, setRevision] = useState<Revision>();
  const [plan, setPlan] = useState<PlanRecord>();
  const [planText, setPlanText] = useState('');
  const [editPlan, setEditPlan] = useState(false);
  const [run, setRun] = useState<Run>();
  const [tab, setTab] = useState<'results' | 'history' | 'compare' | 'static'>('results');
  const [mobile, setMobile] = useState('code');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [consent, setConsent] = useState(false);
  const [includeCode, setIncludeCode] = useState(false);
  const [fileName, setFileName] = useState('');
  const [addFile, setAddFile] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const [diff, setDiff] = useState<{ path: string; diff: string }[]>();
  const [comparison, setComparison] = useState<Comparison>();
  const [compareBefore, setCompareBefore] = useState('');
  const [compareAfter, setCompareAfter] = useState('');
  const [explanation, setExplanation] = useState<Explanation>();
  const [deleteOpen, setDeleteOpen] = useState(false);
  const dirty =
    !revision ||
    JSON.stringify(revision.files) !== JSON.stringify(files) ||
    revision.requirements !== requirements;
  const planDirty = !!plan && planText !== JSON.stringify(plan.plan, null, 2);
  const running = run?.state === 'running' || run?.state === 'queued';
  const chosenFile = files.find((f) => f.path === activeFile);
  const sample = samples.find((s) => s.id === sampleId);
  const refresh = async () => {
    const data = await api<SessionData>('/state');
    setSession(data);
    return data;
  };
  async function action(label: string, fn: () => Promise<void>) {
    setBusy(label);
    setError('');
    setNotice('');
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : '오류가 발생했습니다.');
    } finally {
      setBusy('');
    }
  }
  useEffect(() => {
    let mounted = true;
    void (async () => {
      try {
        const h = await api<Health>('/health');
        const s = await api<Sample[]>('/samples');
        const data = await api<SessionData>('/state');
        if (mounted) {
          setHealth(h);
          setSamples(s);
          setSession(data);
        }
      } catch (e) {
        if (mounted) setError(String(e));
      }
    })();
    return () => {
      mounted = false;
    };
  }, []);
  useEffect(() => {
    if (!run || !running) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      try {
        const updated = await api<Run>(`/runs/${run.id}`);
        if (cancelled) return;
        setRun(updated);
        if (updated.state === 'running' || updated.state === 'queued')
          timer = setTimeout(() => void poll(), 700);
        else await refresh();
      } catch (e) {
        if (!cancelled) {
          setError(String(e));
          timer = setTimeout(() => void poll(), 2000);
        }
      }
    };
    timer = setTimeout(() => void poll(), 500);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [run?.id, running]); // Poll only the selected live execution.
  function selectPlan(p: PlanRecord | undefined) {
    setPlan(p);
    setPlanText(p ? JSON.stringify(p.plan, null, 2) : '');
    setEditPlan(false);
  }
  function loadRevision(r: Revision) {
    setRevision(r);
    setFiles(structuredClone(r.files));
    setRequirements(r.requirements);
    setActiveFile(r.files[0].path);
    setSampleId(r.builtin?.id ?? 'custom');
  }
  async function startSample(id: string, variant: 'bug' | 'fixed' = 'bug', preservePlan = false) {
    const s = samples.find((s) => s.id === id)!;
    const r = await api<Revision>('/revisions', {
      files: s[variant],
      requirements: s.requirements,
      label: `${s.name} · 내장 ${variant === 'bug' ? '버그' : '수정'} 버전`,
      demoId: s.id,
    });
    loadRevision(r);
    setStarted(true);
    if (!preservePlan || plan?.requirementsVersion !== r.requirementsVersion) selectPlan(undefined);
    setNotice(
      variant === 'fixed'
        ? s.fixExplanation
        : '내장 예제 원본을 불러왔습니다. 검사 계획을 확인해 주세요.',
    );
    await refresh();
    return r;
  }
  async function saveRevision() {
    if (!dirty && revision) return revision;
    const r = await api<Revision>('/revisions', {
      files,
      requirements,
      label: `${sample?.name ?? '내 프로젝트'} · 리비전 ${(session?.revisions.length ?? 0) + 1}`,
    });
    setRevision(r);
    if (plan && plan.requirementsVersion !== r.requirementsVersion) selectPlan(undefined);
    await refresh();
    return r;
  }
  async function analyze(provider: 'demo' | 'live' | 'local') {
    const r = await saveRevision();
    const p = await api<PlanRecord>('/analyze', { revisionId: r.id, provider, consent });
    selectPlan(p);
    setMobile('plan');
    await refresh();
  }
  async function executeRun() {
    if (!revision || !plan) return;
    const r = await api<Run>('/runs', {
      revisionId: revision.id,
      planId: plan.id,
      planHash: plan.planHash,
    });
    setRun(r);
    setExplanation(undefined);
    setTab('results');
    setMobile('results');
    await refresh();
  }
  async function fixedVersion() {
    if (!revision?.builtin) return;
    const old = revision;
    const r = await startSample(old.builtin!.id, 'fixed', true);
    setDiff(await api(`/diff?before=${old.id}&after=${r.id}`));
  }
  async function openRun(r: Run) {
    setRun(await api(`/runs/${r.id}`));
    setExplanation(undefined);
    setTab('results');
  }
  function customStart() {
    setStarted(true);
    setFiles([
      {
        path: 'index.html',
        content:
          '<!doctype html>\n<html lang="ko">\n<head><meta charset="UTF-8"><title>내 앱</title></head>\n<body>\n  <h1>내 앱</h1>\n</body>\n</html>',
      },
    ]);
    setRequirements('');
    setRevision(undefined);
    setSampleId('custom');
    selectPlan(undefined);
    setRun(undefined);
  }
  async function importFiles(list: FileList | null) {
    if (!list) return;
    const incoming: SourceFile[] = [];
    for (const file of Array.from(list)) {
      if (file.size > (health?.limits.bytes ?? 1048576))
        throw new Error('파일 크기 한도를 초과했습니다.');
      incoming.push({
        path: file.webkitRelativePath || file.name,
        content: new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer()),
      });
    }
    const next = [...files.filter((f) => !incoming.some((n) => n.path === f.path)), ...incoming];
    if (next.length > (health?.limits.files ?? 20))
      throw new Error('최대 파일 개수를 초과했습니다.');
    if (
      new TextEncoder().encode(next.map((f) => f.content).join('')).length >
      (health?.limits.bytes ?? 1048576)
    )
      throw new Error('총 코드 크기 한도를 초과했습니다.');
    setFiles(next);
    setActiveFile(incoming[0]?.path || activeFile);
    setNotice('파일을 가져왔습니다. 서버 검증을 위해 리비전을 저장하세요.');
  }
  const executionBlocked = !revision?.builtin && !health?.custom;
  const emptyPlan = !!plan && plan.plan.tests.length === 0;
  return (
    <div className="app-shell">
      <header className="topbar">
        <button className="brand" onClick={() => setStarted(false)}>
          <span className="brand-mark">
            <CheckCheck size={24} />
          </span>
          <span>
            Code<span className="brand-light">Check</span>
          </span>
          <span className="beta">BETA</span>
        </button>
        <nav>
          <span className="nav-active">검사 워크스페이스</span>
          <button
            onClick={() => {
              setStarted(true);
              setTab('history');
              setMobile('results');
            }}
          >
            실행 기록
          </button>
        </nav>
        <span className="local-label">
          <span className="dot" />
          {health?.appMode === 'public' ? '웹 워크스페이스' : '로컬 워크스페이스'}
        </span>
      </header>
      {error && (
        <div role="alert" className="banner error">
          <CircleAlert size={18} />
          <span>{error}</span>
          <button aria-label="오류 닫기" onClick={() => setError('')}>
            <X size={16} />
          </button>
        </div>
      )}
      {notice && (
        <div role="status" className="banner notice">
          <CircleCheck size={17} />
          <span>{notice}</span>
          <button aria-label="안내 닫기" onClick={() => setNotice('')}>
            <X size={16} />
          </button>
        </div>
      )}
      {!started ? (
        <main className="landing">
          <div className="eyebrow">
            <FlaskConical size={15} /> REQUIREMENTS → REAL EVIDENCE
          </div>
          <h1>
            코드는 작성했으니까,
            <br />
            <span>이제 동작을 확인하세요.</span>
          </h1>
          <p className="hero-copy">
            작성한 코드가 요구사항대로 작동하는지, 실제 테스트로 확인하세요.
            <br />
            검사 기준은 직접 승인하고, 결과는 실행 근거로 확인합니다.
          </p>
          <div className="hero-actions">
            <button
              className="primary"
              disabled={!samples.length || !!busy}
              onClick={() =>
                void action('예제 준비', async () => {
                  await startSample('memo');
                })
              }
            >
              예제로 시작 <ArrowRight size={18} />
            </button>
            <button className="secondary" onClick={customStart}>
              <Code2 size={17} />내 코드 입력
            </button>
          </div>
          <div className="capabilities">
            <span>
              <Sparkles size={15} />
              {health?.aiReason ?? '환경 확인 중'}
            </span>
            <span>
              <ShieldCheck size={15} />
              실행:{' '}
              {health?.custom
                ? '내 코드 · Chromium'
                : health?.browser
                  ? '내장 예제 · Chromium'
                  : '브라우저 준비 필요'}
            </span>
            <span>HTML · CSS · JavaScript</span>
          </div>
          <section className="sample-section">
            <div className="section-heading">
              <div>
                <span className="eyebrow">TRY A SMALL APP</span>
                <h2>작은 예제에서 시작해 보세요</h2>
              </div>
              <span>버그 재현부터 같은 기준 재검사까지</span>
            </div>
            <div className="sample-grid">
              {samples.map((s, i) => (
                <button
                  key={s.id}
                  className="sample-card"
                  disabled={!!busy}
                  onClick={() =>
                    void action('예제 준비', async () => {
                      await startSample(s.id);
                    })
                  }
                >
                  <div className="sample-icon">
                    {i === 0 ? <FileCode2 /> : i === 1 ? <Layers3 /> : <Code2 />}
                  </div>
                  <span className="sample-num">0{i + 1}</span>
                  <h3>{s.name}</h3>
                  <p>{s.description}</p>
                  <span className="card-link">
                    검사 시작하기 <ArrowUpRight size={16} />
                  </span>
                </button>
              ))}
            </div>
          </section>
          <div className="scope-note">
            <LockKeyhole size={18} />
            <div>
              <strong>실행 범위를 명확하게.</strong>
              <p>
                index.html로 시작하는 작은 정적 웹앱을 지원합니다. 백엔드·DB·외부 API·npm 빌드
                프로젝트는 이번 버전의 실행 범위에 포함되지 않습니다.
              </p>
            </div>
          </div>
        </main>
      ) : (
        <main className="workspace">
          <div className="workspace-heading">
            <div>
              <div className="breadcrumb">
                워크스페이스 <span>/</span> {sample?.name ?? '내 프로젝트'}
              </div>
              <h1>
                {sample?.name ?? '코드'} 검사{' '}
                <span className="version-label">
                  {revision?.builtin
                    ? revision.builtin.variant === 'bug'
                      ? '내장 버그 버전'
                      : '내장 수정 버전'
                    : '사용자 코드'}
                </span>
              </h1>
            </div>
            <div className="heading-actions">
              <button className="subtle" onClick={() => setDeleteOpen(true)}>
                <Trash2 size={15} />
                데이터 삭제
              </button>
              <button
                className="secondary"
                disabled={!files.length || !!busy || !requirements.trim() || !dirty}
                onClick={() =>
                  void action('리비전 저장', async () => {
                    await saveRevision();
                    setNotice('새 리비전으로 저장했습니다.');
                  })
                }
              >
                <Save size={15} />
                리비전 저장
              </button>
            </div>
          </div>
          <div className="workflow">
            <span className={dirty ? 'current' : 'done'}>
              <b>01</b> 코드 입력
            </span>
            <i />
            <span className={plan && !plan.approved ? 'current' : plan?.approved ? 'done' : ''}>
              <b>02</b> 검사 계획 승인
            </span>
            <i />
            <span className={running ? 'current' : run ? 'done' : ''}>
              <b>03</b> 실제 실행
            </span>
            <i />
            <span className={run?.state === 'completed' ? 'current' : ''}>
              <b>04</b> 근거 확인 · 재검사
            </span>
          </div>
          <div className="mode-strip">
            <span>
              <Sparkles size={14} />
              {health?.aiReason}
            </span>
            <span>
              <LockKeyhole size={14} />
              {health?.custom
                ? '사용자 웹 코드 실행 가능'
                : (health?.customReason ?? '실행 환경 확인 중')}
            </span>
          </div>
          <div className="mobile-tabs">
            {[
              ['files', '파일'],
              ['code', '코드'],
              ['plan', '검사 계획'],
              ['results', '결과'],
            ].map(([key, label]) => (
              <button
                key={key}
                className={mobile === key ? 'active' : ''}
                onClick={() => setMobile(key)}
              >
                {label}
              </button>
            ))}
          </div>
          <section className="editor-grid">
            <aside className={`file-panel panel mobile-${mobile === 'files'}`}>
              <div className="panel-heading">
                <span>
                  <Files size={15} />
                  프로젝트 파일
                </span>
                <span className="muted">{files.length}</span>
              </div>
              <div className="file-panel-content">
                <label className="field-label" htmlFor="sample">
                  예제 선택
                </label>
                <select
                  id="sample"
                  value={sampleId}
                  disabled={!!busy}
                  onChange={(e) =>
                    e.target.value === 'custom'
                      ? customStart()
                      : void action('예제 준비', async () => {
                          await startSample(e.target.value);
                        })
                  }
                >
                  <option value="custom">내 코드</option>
                  {samples.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
                <div className="file-list">
                  {files.map((f) => (
                    <div
                      key={f.path}
                      className={`file-row ${activeFile === f.path ? 'selected' : ''}`}
                    >
                      <button
                        onClick={() => {
                          setActiveFile(f.path);
                          setMobile('code');
                        }}
                      >
                        <span className={`file-type ${f.path.split('.').pop()}`}>
                          {f.path.endsWith('.html') ? '◇' : f.path.endsWith('.css') ? '#' : 'JS'}
                        </span>
                        <span>{f.path}</span>
                      </button>
                      <button
                        aria-label={`${f.path} 삭제`}
                        title="파일 삭제"
                        className="file-delete"
                        onClick={() => {
                          setFiles(files.filter((x) => x.path !== f.path));
                          if (activeFile === f.path)
                            setActiveFile(files.find((x) => x.path !== f.path)?.path ?? '');
                        }}
                      >
                        <X size={12} />
                      </button>
                    </div>
                  ))}
                </div>
                <div className="file-tools">
                  <button onClick={() => setAddFile(!addFile)}>
                    <Plus size={14} />
                    파일 추가
                  </button>
                  <button onClick={() => fileInput.current?.click()}>
                    <Upload size={14} />
                    가져오기
                  </button>
                  <input
                    ref={fileInput}
                    type="file"
                    accept=".html,.css,.js"
                    multiple
                    hidden
                    onChange={(e) => {
                      void action('파일 가져오기', () => importFiles(e.target.files));
                      e.target.value = '';
                    }}
                  />
                </div>
                {addFile && (
                  <form
                    className="add-file-form"
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (!fileName || files.some((f) => f.path === fileName)) {
                        setError('중복되지 않는 파일명을 입력하세요.');
                        return;
                      }
                      setFiles([...files, { path: fileName, content: '' }]);
                      setActiveFile(fileName);
                      setFileName('');
                      setAddFile(false);
                    }}
                  >
                    <input
                      aria-label="새 파일 경로"
                      placeholder="assets/app.js"
                      value={fileName}
                      onChange={(e) => setFileName(e.target.value)}
                    />
                    <button className="secondary" type="submit">
                      추가
                    </button>
                  </form>
                )}
                <div className="file-info">
                  <span>
                    진입점 <code>index.html</code>
                  </span>
                  <span>UTF-8 · 최대 {health?.limits.files ?? 20}개 / 1 MiB</span>
                </div>
                {session && session.revisions.length > 0 && (
                  <div className="revision-picker">
                    <label className="field-label" htmlFor="revision">
                      저장된 리비전
                    </label>
                    <select
                      id="revision"
                      value={revision?.id ?? ''}
                      onChange={(e) => {
                        const r = session.revisions.find((r) => r.id === e.target.value);
                        if (r) {
                          loadRevision(r);
                          if (plan?.requirementsVersion !== r.requirementsVersion)
                            selectPlan(undefined);
                        }
                      }}
                    >
                      <option value="" disabled>
                        리비전 선택
                      </option>
                      {[...session.revisions].reverse().map((r, i) => (
                        <option key={r.id} value={r.id}>
                          {session.revisions.length - i}. {r.label}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>
              <div className="privacy-warning">
                <LockKeyhole size={15} />
                <p>.env, API 키, 개인정보와 기밀 코드는 올리지 마세요.</p>
              </div>
            </aside>
            <section className={`code-panel panel mobile-${mobile === 'code'}`}>
              <div className="panel-heading">
                <span>
                  <Code2 size={16} />
                  {activeFile || '파일을 선택하세요'}
                </span>
                <span className={`save-state ${dirty ? 'unsaved' : ''}`}>
                  <span className="dot" />
                  {dirty ? '저장되지 않은 변경' : '리비전 저장됨'}
                </span>
              </div>
              <div className="editor-wrap">
                {chosenFile ? (
                  <CodeMirror
                    aria-label="코드 편집기"
                    value={chosenFile.content}
                    height="100%"
                    theme="dark"
                    extensions={[
                      activeFile.endsWith('.html')
                        ? html()
                        : activeFile.endsWith('.css')
                          ? css()
                          : javascript(),
                    ]}
                    onChange={(value) =>
                      setFiles((current) =>
                        current.map((f) => (f.path === activeFile ? { ...f, content: value } : f)),
                      )
                    }
                    basicSetup={{ lineNumbers: true, foldGutter: true, autocompletion: true }}
                  />
                ) : (
                  <div className="empty-state">
                    <FileCode2 size={30} />
                    <p>파일을 추가하거나 선택하세요.</p>
                  </div>
                )}
              </div>
              <div className="editor-footer">
                <span>{chosenFile?.content.split('\n').length ?? 0} lines</span>
                <span>
                  {activeFile.endsWith('.js')
                    ? 'JavaScript'
                    : activeFile.endsWith('.css')
                      ? 'CSS'
                      : 'HTML'}{' '}
                  <span className="separator">|</span> UTF-8
                </span>
              </div>
            </section>
            <section className={`plan-panel panel mobile-${mobile === 'plan'}`}>
              <div className="panel-heading">
                <span>
                  <FlaskConical size={16} />
                  요구사항 & 검사 계획
                </span>
                <span className="tiny-label">PLAN</span>
              </div>
              <div className="plan-scroll">
                <label className="field-label" htmlFor="requirements">
                  어떤 동작을 확인할까요?
                </label>
                <textarea
                  id="requirements"
                  rows={4}
                  value={requirements}
                  placeholder="입력과 기대 결과를 구체적으로 적어주세요."
                  onChange={(e) => {
                    setRequirements(e.target.value);
                    selectPlan(undefined);
                  }}
                />
                <div className="analysis-actions">
                  <button
                    className="secondary"
                    disabled={!!busy || !requirements.trim() || !files.length}
                    onClick={() => void action('계획 준비', () => analyze('demo'))}
                  >
                    <FlaskConical size={14} />
                    예제 계획 불러오기
                  </button>
                  <button
                    className="secondary"
                    disabled={!!busy || !requirements.trim() || !files.length}
                    onClick={() =>
                      void action('직접 계획 준비', async () => {
                        await analyze('demo');
                        setEditPlan(true);
                      })
                    }
                  >
                    계획 JSON 입력
                  </button>
                  {(health?.aiMode === 'live' || health?.aiMode === 'local') && (
                    <button
                      className="secondary"
                      disabled={
                        !!busy ||
                        (health.aiMode === 'live' && !consent) ||
                        !health.aiAvailable ||
                        !requirements.trim()
                      }
                      onClick={() =>
                        void action('AI 계획 생성', () =>
                          analyze(health.aiMode === 'local' ? 'local' : 'live'),
                        )
                      }
                    >
                      <Sparkles size={14} />
                      {health.aiMode === 'local' ? '서버 AI로 계획 생성' : 'AI 분석'}
                    </button>
                  )}
                </div>
                {sampleId === 'custom' && (
                  <p className="help">
                    {health?.aiMode === 'local'
                      ? '서버 내부 AI가 검사 계획 초안을 만듭니다. 입력과 기대 결과를 구체적으로 적고 생성된 단계를 확인해 승인하세요. 첫 요청은 모델 로딩으로 시간이 걸릴 수 있습니다.'
                      : 'HTML·CSS·브라우저 JavaScript를 검사합니다. AI 연결 없이 검사하려면 계획 JSON을 직접 입력하세요. 외부 CDN·API와 서버 프로그램 실행은 지원하지 않습니다.'}
                  </p>
                )}
                {health?.aiMode === 'live' && (
                  <label className="checkbox consent">
                    <input
                      type="checkbox"
                      checked={consent}
                      onChange={(e) => setConsent(e.target.checked)}
                    />
                    현재 코드·요구사항·실행 근거를 OpenAI API에 보내는 데 동의합니다.
                  </label>
                )}
                {plan ? (
                  <>
                    <div className="plan-title">
                      <h3>
                        검사 계획 <span>{plan.plan.tests.length}</span>
                      </h3>
                      <button className="text-button" onClick={() => setEditPlan(!editPlan)}>
                        {editPlan ? '카드 보기' : 'JSON 편집'}
                      </button>
                    </div>
                    {emptyPlan && (
                      <div className="requirement-card" role="alert" aria-label="검사 항목 없음">
                        <strong>실행할 검사 항목이 없습니다.</strong>
                        <p className="help">
                          {health?.aiMode === 'demo'
                            ? '현재 예제 계획 모드는 새로운 요구사항의 검사 단계를 자동으로 만들지 않습니다. 계획 JSON에 입력값·대상·기대 결과를 작성하거나 서버의 AI 연결을 설정하세요.'
                            : '분석된 요구사항에 실행 가능한 검사가 없습니다. 확인 질문에 맞춰 요구사항을 구체화하거나 계획 JSON에 검사 단계를 추가하세요.'}
                        </p>
                        {!editPlan && (
                          <button className="secondary full" onClick={() => setEditPlan(true)}>
                            검사 항목 작성하기
                          </button>
                        )}
                      </div>
                    )}
                    {editPlan ? (
                      <>
                        <textarea
                          className="plan-json"
                          aria-label="검사 계획 JSON"
                          value={planText}
                          onChange={(e) => setPlanText(e.target.value)}
                        />
                        <button
                          className="secondary full"
                          disabled={!!busy || !planDirty || dirty}
                          onClick={() =>
                            void action('새 계획 저장', async () => {
                              const p = await api<PlanRecord>('/plans', {
                                revisionId: revision!.id,
                                plan: JSON.parse(planText),
                              });
                              selectPlan(p);
                              await refresh();
                            })
                          }
                        >
                          새 계획으로 저장 · 승인 해제
                        </button>
                        <p className="help">
                          변경된 계획은 다시 승인해야 합니다. 이전 실행과는 동일 기준으로 비교하지
                          않습니다.
                        </p>
                      </>
                    ) : (
                      <div className="plan-cards">
                        {plan.plan.requirements.map((r) => (
                          <div className="requirement-card" key={r.id}>
                            <span className="requirement-id">{r.id}</span>
                            <h4>{r.behavior}</h4>
                            {plan.plan.tests
                              .filter((t) => t.requirementId === r.id)
                              .map((t) => (
                                <details key={t.testId}>
                                  <summary>
                                    <Check size={13} />
                                    {t.title}
                                    <span>{t.steps.length}단계</span>
                                  </summary>
                                  <div className="test-plan-detail">
                                    <p>전제: 비어 있는 새 브라우저 컨텍스트</p>
                                    <p>입력: {t.inputs.map(display).join(', ')}</p>
                                    <p>기대: {t.expected}</p>
                                    <ol>
                                      {t.steps.map((s, i) => (
                                        <li key={i}>
                                          <code>{s.op}</code>
                                          {'target' in s && <span>{JSON.stringify(s.target)}</span>}
                                          {'value' in s && <span>값: {display(s.value)}</span>}
                                        </li>
                                      ))}
                                    </ol>
                                  </div>
                                </details>
                              ))}
                            {!plan.plan.tests.some((t) => t.requirementId === r.id) && (
                              <>
                                <Badge status="not_run" />
                                <p className="help">{r.reason || '연결된 검사 없음'}</p>
                                {r.questions.map((q) => (
                                  <p className="help" key={q}>
                                    확인 질문: {q}
                                  </p>
                                ))}
                              </>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                    {plan.warnings.length > 0 && (
                      <details className="warnings">
                        <summary>
                          <CircleAlert size={14} />
                          대상 확인 안내 {plan.warnings.length}개
                        </summary>
                        {plan.warnings.map((w) => (
                          <p key={w}>{w}</p>
                        ))}
                      </details>
                    )}
                    <div className="plan-hash">
                      PLAN HASH <code>{plan.planHash.slice(0, 16)}</code>
                    </div>
                  </>
                ) : (
                  <div className="plan-placeholder">
                    <Layers3 size={26} />
                    <p>요구사항을 검사 계획으로</p>
                    <span>
                      입력값과 기대 결과를 확인한 후<br />
                      계획을 승인하면 실행할 수 있습니다.
                    </span>
                  </div>
                )}
              </div>
              <div className="run-controls">
                {plan && (
                  <label className="checkbox">
                    <input
                      aria-label="검사 계획 승인"
                      type="checkbox"
                      checked={(plan.approved || busy === '계획 승인') && !planDirty && !emptyPlan}
                      disabled={plan.approved || dirty || planDirty || !!busy || emptyPlan}
                      onChange={() =>
                        void action('계획 승인', async () => {
                          const p = await api<PlanRecord>(`/plans/${plan.id}/approve`, {
                            planHash: plan.planHash,
                          });
                          selectPlan(p);
                          await refresh();
                        })
                      }
                    />
                    입력·전제조건·기대 결과를 확인하고 승인합니다.
                  </label>
                )}
                <button
                  className="primary full"
                  disabled={
                    !!busy ||
                    running ||
                    dirty ||
                    !plan?.approved ||
                    planDirty ||
                    executionBlocked ||
                    emptyPlan
                  }
                  onClick={() => void action('실행 예약', executeRun)}
                >
                  {running ? (
                    <LoaderCircle size={17} className="spin" />
                  ) : (
                    <Play size={16} fill="currentColor" />
                  )}
                  {running
                    ? run?.state === 'queued'
                      ? '실행 대기 중'
                      : '브라우저 검사 중'
                    : '승인한 계획 실행'}
                </button>
                {running && (
                  <button
                    className="subtle full"
                    onClick={() =>
                      void action('실행 취소', async () => {
                        setRun(await api(`/runs/${run!.id}/cancel`, {}));
                      })
                    }
                  >
                    <Square size={12} />
                    실행 취소
                  </button>
                )}
                <p>
                  {emptyPlan
                    ? EMPTY_PLAN_MESSAGE
                    : executionBlocked
                      ? health?.customReason
                      : !health?.browser
                        ? '브라우저 미설치: setup:browser 후 실행하세요.'
                        : dirty
                          ? '변경 내용을 먼저 리비전으로 저장하세요.'
                          : '실제 Chromium 실행 · 외부 HTTP·WebSocket 요청 제한'}
                </p>
              </div>
            </section>
          </section>
          <section className={`results-panel panel mobile-${mobile === 'results'}`}>
            <div className="results-nav">
              <div className="result-tabs">
                {[
                  ['results', '검사 결과', Terminal],
                  ['history', '실행 기록', History],
                  ['compare', '수정 전후 비교', GitCompareArrows],
                  ['static', '정적 분석', Code2],
                ].map(([key, label, Icon]) => {
                  const I = Icon as typeof Terminal;
                  return (
                    <button
                      key={String(key)}
                      className={tab === key ? 'active' : ''}
                      onClick={() => setTab(key as typeof tab)}
                    >
                      <I size={15} />
                      {String(label)}
                      {key === 'history' && <span>{session?.runs.length ?? 0}</span>}
                    </button>
                  );
                })}
              </div>
              {run && (
                <div className="export-actions">
                  <label className="checkbox">
                    <input
                      type="checkbox"
                      checked={includeCode}
                      onChange={(e) => setIncludeCode(e.target.checked)}
                    />
                    코드 포함
                  </label>
                  <a
                    href={`/api/runs/${run.id}/report?format=json&includeCode=${includeCode}`}
                    download
                  >
                    JSON ↓
                  </a>
                  <a
                    href={`/api/runs/${run.id}/report?format=md&includeCode=${includeCode}`}
                    download
                  >
                    Markdown ↓
                  </a>
                </div>
              )}
            </div>
            {tab === 'results' &&
              (run ? (
                <div className="result-content">
                  <div className="run-summary">
                    <div>
                      <div className="eyebrow">
                        {running ? 'LIVE EXECUTION' : 'EXECUTION REPORT'}
                      </div>
                      <h2>
                        {running
                          ? '실제 동작을 확인하고 있습니다'
                          : run.state === 'cancelled'
                            ? '실행이 취소되었습니다'
                            : '승인한 기준으로 확인한 결과'}
                      </h2>
                      <p>
                        {session?.revisions.find((r) => r.id === run.revisionId)?.label}{' '}
                        <span>·</span> {run.environment}
                      </p>
                    </div>
                    <div className="summary-counts">
                      {(Object.entries(summary(run)) as [Status, number][]).map(([s, n]) => (
                        <div key={s}>
                          <strong className={s}>{n}</strong>
                          <Badge status={s} />
                        </div>
                      ))}
                    </div>
                  </div>
                  <div className="result-meta">
                    <span>
                      실행 <code>{run.id.slice(0, 8)}</code>
                    </span>
                    <span>
                      코드 <code>{run.codeHash.slice(0, 12)}</code>
                    </span>
                    <span>
                      계획 <code>{run.planHash.slice(0, 12)}</code>
                    </span>
                    <span>{new Date(run.createdAt).toLocaleString('ko-KR')}</span>
                  </div>
                  {run.results.map((r) => (
                    <ResultCard
                      key={r.testId}
                      result={r}
                      runId={run.id}
                      plan={session?.plans.find((p) => p.id === run.planId)}
                    />
                  ))}
                  {!running && revision?.builtin?.variant === 'bug' && (
                    <div className="fix-callout">
                      <div>
                        <GitCompareArrows size={21} />
                        <div>
                          <strong>수정본을 같은 기준으로 확인하세요</strong>
                          <p>
                            서버에 준비된 내장 수정 예시를 새 리비전으로 엽니다. AI 자동 수정이
                            아닙니다.
                          </p>
                        </div>
                      </div>
                      <button
                        className="secondary"
                        disabled={!!busy}
                        onClick={() => void action('내장 수정본 준비', fixedVersion)}
                      >
                        내장 수정본 불러오기 <ArrowRight size={16} />
                      </button>
                    </div>
                  )}
                  <details className="event-log" open={running}>
                    <summary>
                      <Terminal size={15} />
                      실제 실행 기록 <span>{run.events.length} events</span>
                    </summary>
                    <ol>
                      {run.events.map((event, i) => (
                        <li key={i}>
                          <time>
                            {new Date(event.time).toLocaleTimeString('ko-KR', { hour12: false })}
                          </time>
                          <span>
                            {event.testId && <b>{event.testId} </b>}
                            {event.message}
                          </span>
                        </li>
                      ))}
                    </ol>
                  </details>
                  {(health?.aiMode === 'live' || health?.aiMode === 'local') && !running && (
                    <button
                      className="secondary"
                      disabled={
                        !!busy || (health.aiMode === 'live' && !consent) || !health.aiAvailable
                      }
                      onClick={() =>
                        void action('AI 근거 해설', async () =>
                          setExplanation(await api(`/runs/${run.id}/explain`, { consent })),
                        )
                      }
                    >
                      <Sparkles size={15} />
                      AI 근거 해설 요청
                    </button>
                  )}
                  {explanation && (
                    <div className="explanation">
                      <h3>AI 해설 · 원인은 추정입니다</h3>
                      {explanation.observations.map((o, i) => (
                        <p key={i}>
                          {o.testId}: {o.text}
                        </p>
                      ))}
                      {explanation.causes.map((c, i) => (
                        <div key={i}>
                          <strong>{c.testId} 원인 추정</strong>
                          <p>{c.hypothesis}</p>
                          {c.file && (
                            <code>
                              {c.file}:{c.line}
                            </code>
                          )}
                          <p>수정 제안: {c.suggestion}</p>
                        </div>
                      ))}
                    </div>
                  )}
                  <p className="scope-disclaimer">
                    이 결과는 승인된 검사 범위에만 해당합니다. 코드 전체의 버그 부재나 안전성을
                    의미하지 않습니다.
                  </p>
                </div>
              ) : (
                <div className="empty-state results-empty">
                  <span className="empty-icon">
                    <Terminal size={25} />
                  </span>
                  <h3>첫 실행을 기다리고 있습니다</h3>
                  <p>
                    검사 계획을 승인하면 실제 브라우저에서 실행한 결과와 근거가 여기에 표시됩니다.
                  </p>
                  <span>
                    01 계획 확인 <ArrowRight size={12} />
                    02 승인 <ArrowRight size={12} />
                    03 실제 실행
                  </span>
                </div>
              ))}
            {tab === 'history' && (
              <div className="history-content">
                {session?.runs.length ? (
                  [...session.runs].reverse().map((r) => (
                    <button
                      className="history-row"
                      key={r.id}
                      onClick={() => void action('실행 열기', () => openRun(r))}
                    >
                      <History size={17} />
                      <span>
                        <strong>
                          {session.revisions.find((v) => v.id === r.revisionId)?.label}
                        </strong>
                        <small>
                          {new Date(r.createdAt).toLocaleString('ko-KR')} · {r.state}
                        </small>
                      </span>
                      <code>{r.planHash.slice(0, 12)}</code>
                      <span>
                        통과 {summary(r).passed} / 실패 {summary(r).failed}
                      </span>
                      <ArrowUpRight size={16} />
                    </button>
                  ))
                ) : (
                  <div className="empty-state">
                    <History />
                    <p>아직 실행 기록이 없습니다.</p>
                  </div>
                )}
              </div>
            )}
            {tab === 'static' && (
              <div className="static-content">
                <h3>정적 분석에서 확인 · 실행 판정과 별도</h3>
                <p>
                  저장된 리비전의 JavaScript 구문을 Acorn으로 확인합니다. HTML/CSS 의미 검증이나
                  모든 코드 결함을 검사하지는 않습니다.
                </p>
                {dirty && (
                  <div className="inline-warning">
                    현재 편집 내용은 저장되지 않았습니다. 아래는 마지막 저장 리비전의 결과입니다.
                  </div>
                )}
                {revision?.findings.length ? (
                  revision.findings.map((f, i) => (
                    <div className="finding" key={i}>
                      <Badge status={f.kind === 'confirmed' ? 'failed' : 'inconclusive'} />
                      <strong>
                        {f.kind === 'confirmed' ? '정적 분석에서 확인' : '코드상 문제 의심'}
                      </strong>
                      <code>
                        {f.file}:{f.line ?? '?'}
                      </code>
                      <p>{f.message}</p>
                      <small>{f.source}</small>
                    </div>
                  ))
                ) : (
                  <div className="empty-state">
                    <Code2 />
                    <p>
                      {revision
                        ? '이 구문 검사에서 확인한 문제가 없습니다.'
                        : '리비전을 저장하면 정적 분석을 수행합니다.'}
                    </p>
                  </div>
                )}
              </div>
            )}
            {tab === 'compare' && (
              <div className="compare-content">
                <h3>같은 검사 계획으로 수정 전후 비교</h3>
                <p>계획 해시와 요구사항 버전이 같고 완료된 실행끼리 비교합니다.</p>
                <div className="compare-controls">
                  <select
                    aria-label="수정 전 실행"
                    value={compareBefore}
                    onChange={(e) => {
                      setCompareBefore(e.target.value);
                      setComparison(undefined);
                    }}
                  >
                    <option value="">수정 전 실행 선택</option>
                    {session?.runs.map((r) => (
                      <option key={r.id} value={r.id}>
                        {session.revisions.find((v) => v.id === r.revisionId)?.label} /{' '}
                        {r.id.slice(0, 6)}
                      </option>
                    ))}
                  </select>
                  <ArrowRight size={16} />
                  <select
                    aria-label="수정 후 실행"
                    value={compareAfter}
                    onChange={(e) => {
                      setCompareAfter(e.target.value);
                      setComparison(undefined);
                    }}
                  >
                    <option value="">수정 후 실행 선택</option>
                    {session?.runs.map((r) => (
                      <option key={r.id} value={r.id}>
                        {session.revisions.find((v) => v.id === r.revisionId)?.label} /{' '}
                        {r.id.slice(0, 6)}
                      </option>
                    ))}
                  </select>
                  <button
                    className="primary"
                    disabled={
                      !compareBefore ||
                      !compareAfter ||
                      compareBefore === compareAfter ||
                      !!busy ||
                      session?.runs.find((r) => r.id === compareBefore)?.state !== 'completed' ||
                      session?.runs.find((r) => r.id === compareAfter)?.state !== 'completed'
                    }
                    onClick={() =>
                      void action('동일 기준 비교', async () => {
                        setComparison(
                          await api(`/compare?before=${compareBefore}&after=${compareAfter}`),
                        );
                        const b = session!.runs.find((r) => r.id === compareBefore)!;
                        const a = session!.runs.find((r) => r.id === compareAfter)!;
                        setDiff(await api(`/diff?before=${b.revisionId}&after=${a.revisionId}`));
                      })
                    }
                  >
                    비교하기
                  </button>
                </div>
                {comparison?.map((r) => (
                  <div className="comparison-row" key={r.testId}>
                    <span>
                      <code>{r.testId}</code> {r.title}
                    </span>
                    <Badge status={r.before} />
                    <ArrowRight size={14} />
                    <Badge status={r.after} />
                    <strong>{r.change}</strong>
                  </div>
                ))}
              </div>
            )}
          </section>
          <footer className="workspace-footer">
            <span>
              <ShieldCheck size={14} />
              실제 실행에 근거한 검수
            </span>
            <span>세션별 비공개 저장 · 기본 24시간 보관</span>
          </footer>
        </main>
      )}
      {busy && (
        <div className="activity" role="status">
          <LoaderCircle className="spin" size={17} />
          {busy} 중…
        </div>
      )}
      {diff && (
        <div className="modal-backdrop">
          <section className="modal" role="dialog" aria-modal="true" aria-label="파일 변경 비교">
            <div className="panel-heading">
              <span>
                <GitCompareArrows size={18} />
                파일별 변경 내용
              </span>
              <button aria-label="비교 닫기" onClick={() => setDiff(undefined)}>
                <X />
              </button>
            </div>
            <div className="modal-body">
              <p>
                리비전 원본은 보존됩니다. 같은 계획을 유지했다면 승인한 계획으로 수정본을 재검사할
                수 있습니다.
              </p>
              {diff.map((f) => (
                <details key={f.path} open={f.path.endsWith('.js')}>
                  <summary>{f.path}</summary>
                  <pre className="diff">
                    {f.diff.split('\n').map((line, i) => (
                      <span
                        key={i}
                        className={
                          line.startsWith('+') ? 'added' : line.startsWith('-') ? 'removed' : ''
                        }
                      >
                        {line}
                        {'\n'}
                      </span>
                    ))}
                  </pre>
                </details>
              ))}
            </div>
            <div className="modal-footer">
              <button className="primary" onClick={() => setDiff(undefined)}>
                변경 확인 완료
              </button>
            </div>
          </section>
        </div>
      )}
      {deleteOpen && (
        <div className="modal-backdrop">
          <section
            className="modal small"
            role="dialog"
            aria-modal="true"
            aria-label="세션 데이터 삭제"
          >
            <h2>이 세션의 데이터를 삭제할까요?</h2>
            <p>진행 중인 검사를 취소하고 모든 코드 리비전·계획·보고서·스크린샷을 삭제합니다.</p>
            <div className="modal-footer">
              <button className="secondary" onClick={() => setDeleteOpen(false)}>
                돌아가기
              </button>
              <button
                className="danger"
                onClick={() =>
                  void action('데이터 삭제', async () => {
                    await api('/data', {}, 'DELETE');
                    setDeleteOpen(false);
                    setStarted(false);
                    setRevision(undefined);
                    selectPlan(undefined);
                    setRun(undefined);
                    setFiles([]);
                    setComparison(undefined);
                    setDiff(undefined);
                    await refresh();
                    setNotice('이 세션의 데이터를 삭제했습니다.');
                  })
                }
              >
                모두 삭제
              </button>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
function ResultCard({
  result: r,
  runId,
  plan,
}: {
  result: TestResult;
  runId: string;
  plan?: PlanRecord;
}) {
  const test = plan?.plan.tests.find((t) => t.testId === r.testId);
  return (
    <details
      className={`result-card ${r.status}`}
      open={r.status === 'failed' || r.status === 'inconclusive'}
    >
      <summary>
        <Badge status={r.status} />
        <span className="test-id">{r.testId}</span>
        <strong>{r.title}</strong>
        <span className="result-duration">{(r.durationMs / 1000).toFixed(1)}s</span>
      </summary>
      <div className="result-details">
        <div className="observation">
          <span>관찰된 사실</span>
          <p>{r.message}</p>
          <small>
            {r.requirementId} · 완료한 assertion {r.assertions}개
          </small>
        </div>
        {test && (
          <details className="reproduction">
            <summary>승인된 재현 단계와 입력</summary>
            <ol>
              {test.steps.map((s, i) => (
                <li key={i}>
                  <code>{JSON.stringify(s)}</code>
                </li>
              ))}
            </ol>
          </details>
        )}
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>단계</th>
                <th>명령</th>
                <th>판정</th>
                <th>기대 결과</th>
                <th>실제 결과</th>
              </tr>
            </thead>
            <tbody>
              {r.steps.map((s) => (
                <tr key={s.index}>
                  <td>{s.index + 1}</td>
                  <td>
                    <code>{s.op}</code>
                  </td>
                  <td>
                    <Badge status={s.status} />
                  </td>
                  <td>{s.expected !== undefined ? display(s.expected) : '—'}</td>
                  <td>{s.actual !== undefined ? display(s.actual) : s.message}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {(r.before || r.after) && (
          <div className="screenshots">
            {[
              { name: r.before, label: '실행 전' },
              ...(r.checkpoints ?? []),
              { name: r.after, label: '실행 후' },
            ].map(
              (shot) =>
                shot.name && (
                  <figure key={shot.name}>
                    <figcaption>{shot.label} · 실제 브라우저 스크린샷</figcaption>
                    <a
                      href={`/api/runs/${runId}/evidence/${shot.name}`}
                      target="_blank"
                      rel="noreferrer"
                    >
                      <img
                        src={`/api/runs/${runId}/evidence/${shot.name}`}
                        alt={`${r.title} ${shot.label}`}
                        loading="lazy"
                      />
                    </a>
                  </figure>
                ),
            )}
          </div>
        )}
        {r.console.length > 0 && (
          <div className="console-errors">
            <strong>콘솔 오류</strong>
            {r.console.map((s, i) => (
              <pre key={i}>{s}</pre>
            ))}
          </div>
        )}
        {r.status === 'failed' && (
          <div className="help">
            원인 추정: 이 결과만으로 원인을 확정하지 않습니다. 승인된 기대값과 실제값이 달라진
            단계의 이벤트 처리·상태 저장 코드를 확인하세요. 코드 위치는 검증하지 않아 표시하지
            않습니다.
          </div>
        )}
      </div>
    </details>
  );
}
