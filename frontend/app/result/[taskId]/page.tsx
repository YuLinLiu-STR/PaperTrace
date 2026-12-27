"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Workspace, { Dialog, remember, useLibrary } from "@/components/Workspace";
import { Compare, Sources, useSource, usePreview } from "@/components/Evidence";
import { exportExample } from "@/lib/example-export";
import {
  ArrowRight,
  BookOpen,
  CheckCircle2,
  Columns2,
  PanelRight,
  Download,
  FileText,
  Grid2X2,
  LayoutDashboard,
  MessagesSquare,
  Network,
  RefreshCw,
  Sparkles,
  Workflow,
} from "lucide-react";
import dynamic from "next/dynamic";
import Link from "next/link";
import {
  AgentEvent,
  AgentRun,
  AgentTraceResponse,
  AnalysisResult,
  ReviewResponse,
  cancelAgentRun,
  exportReport,
  getAgentEvents,
  getAgentRun,
  getAgentTrace,
  getResult,
  retryAgentRun,
  startAnalysis,
  submitAgentInput,
  type Claim,
  type QuoteAudit,
  type Paper,
  type Relation,
  type ExportFormat,
} from "@/lib/api";
import { useParams, useRouter } from "next/navigation";
import OpinionBar from "@/components/OpinionBar";
import ContradictionCards from "@/components/ContradictionCards";
import AiReview, { ReviewProse } from "@/components/AiReview";
import RecommendationPanel from "@/components/RecommendationPanel";
import AgentTrace from "@/components/AgentTrace";

// ECharts 依赖 window, 禁用 SSR
const ContradictionMatrix = dynamic(() => import("@/components/ContradictionMatrix"), {
  ssr: false,
  loading: () => (
    <p className="p-6 text-text-muted" role="status">
      正在加载图表…
    </p>
  ),
});
const DebateNetwork = dynamic(() => import("@/components/DebateNetwork"), {
  ssr: false,
  loading: () => (
    <p className="p-6 text-text-muted" role="status">
      正在加载图表…
    </p>
  ),
});

export default function ResultPage() {
  const { taskId } = useParams<{ taskId: string }>();
  return <ResultContent key={taskId} taskId={taskId} />;
}

function ResultContent({ taskId }: { taskId: string }) {
  const router = useRouter();
  const history = useLibrary();
  const entry = history.find((x) => x.id === taskId);

  const [agentRun, setAgentRun] = useState<AgentRun | null>(null);
  const [agentEvents, setAgentEvents] = useState<AgentEvent[]>([]);
  const [agentTrace, setAgentTrace] = useState<AgentTraceResponse | null>(null);
  const [result, setResult] = useState<AnalysisResult | null>(null);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [exporting, setExporting] = useState<ExportFormat | null>(null);
  const pollRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const eventSequenceRef = useRef(0);

  // —— 轮询 ——
  useEffect(() => {
    let mounted = true;
    const tick = async () => {
      let finished = false;
      try {
        if (taskId === "example") {
          const { default: demo } = await import("@/lib/example.json");
          if (!mounted) return;
          setResult(demo.report as unknown as AnalysisResult);
          setAgentRun({
            run_id: taskId,
            task_id: taskId,
            status: "completed",
            current_phase: "finalize",
            progress: "历史示例",
            pending_question: null,
            error_code: null,
            error_message: null,
            step_count: 0,
            token_usage: 0,
            created_at: "",
            updated_at: "",
          });
          finished = true;
          return;
        }
        const run = await getAgentRun(taskId);
        if (!mounted) return;
        setAgentRun(run);
        finished = run.status === "cancelled";

        const [eventsResponse, traceResponse] = await Promise.allSettled([
          getAgentEvents(taskId, eventSequenceRef.current),
          getAgentTrace(taskId),
        ]);
        if (!mounted) return;
        const newEvents = eventsResponse.status === "fulfilled" ? eventsResponse.value : [];
        if (newEvents.length > 0) {
          eventSequenceRef.current = newEvents[newEvents.length - 1].sequence;
          setAgentEvents((previous) => [...previous, ...newEvents]);
        }
        if (traceResponse.status === "fulfilled") setAgentTrace(traceResponse.value);
        const traceUnavailable = eventsResponse.status === "rejected" || traceResponse.status === "rejected";
        setFetchError(traceUnavailable ? "执行记录暂时无法更新，已有结果仍可阅读，正在自动重试。" : null);

        if (run.status === "completed") {
          const r = await getResult(taskId);
          if (mounted) {
            remember(taskId, r.query);
            setResult(r);
          }
          finished = !traceUnavailable;
        }
      } catch (e: unknown) {
        if (mounted)
          setFetchError(`加载暂时失败，正在自动重试：${e instanceof Error ? e.message : "网络错误"}`);
      } finally {
        if (mounted && !finished) pollRef.current = setTimeout(tick, 2000);
      }
    };
    tick();
    return () => {
      mounted = false;
      if (pollRef.current) clearTimeout(pollRef.current);
    };
  }, [taskId]);

  const runAction = async (action: () => Promise<AgentRun>) => {
    setActionError(null);
    try {
      setAgentRun(await action());
    } catch (e: unknown) {
      setActionError(`操作未完成，请重试：${e instanceof Error ? e.message : "网络错误"}`);
      throw e;
    }
  };

  const handleAgentInput = (content: string) => runAction(() => submitAgentInput(taskId, content));
  const handleAgentCancel = () => runAction(() => cancelAgentRun(taskId));
  const handleAgentRetry = () => runAction(() => retryAgentRun(taskId));

  // —— 刷新数据: 新任务 + 跳转 ——
  const handleRefresh = async () => {
    if (!result) return;
    setRefreshing(true);
    setActionError(null);
    try {
      const limit = entry?.limit || result.papers.length || 20;
      const resp = await startAnalysis(result.query, limit, true);
      remember(resp.task_id, result.query, limit);
      router.push(`/result/${resp.task_id}`);
    } catch (e: unknown) {
      setActionError(`重新分析失败：${e instanceof Error ? e.message : "网络错误"}`);
      setRefreshing(false);
    }
  };

  // —— 导出 ——
  // extras 由 ResultLayout 注入 (主要是 recommendations, 在子组件 state 里),
  // 这样 markdown 导出时能把"研究方向建议"也写进去
  const handleExport = async (format: ExportFormat, extras?: Parameters<typeof exportReport>[2]) => {
    setExporting(format);
    setActionError(null);
    try {
      const { blob, filename } =
        taskId === "example" && result
          ? exportExample(result, format)
          : await exportReport(taskId, format, extras);
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (e: unknown) {
      setActionError(`导出失败，可再次点击导出重试：${e instanceof Error ? e.message : "网络错误"}`);
    } finally {
      setExporting(null);
    }
  };

  // —— 渲染 ——
  if (fetchError && !agentRun) {
    return (
      <Workspace>
        <ErrorScreen message={fetchError} />
      </Workspace>
    );
  }
  if (!agentRun) {
    return (
      <Workspace>
        <SkeletonScreen taskId={taskId} />
      </Workspace>
    );
  }
  if (!result) {
    return (
      <Workspace title="研究进度" current={taskId}>
        <ResultNotice message={actionError || fetchError} />
        <PendingScreen
          query={entry?.title}
          run={agentRun}
          events={agentEvents}
          trace={agentTrace}
          onSubmitInput={handleAgentInput}
          onCancel={handleAgentCancel}
          onRetry={handleAgentRetry}
        />
      </Workspace>
    );
  }

  return (
    <ResultLayout
      taskId={taskId}
      result={result}
      onRefresh={handleRefresh}
      refreshing={refreshing}
      onExport={handleExport}
      exporting={exporting}
      agentRun={agentRun}
      agentEvents={agentEvents}
      agentTrace={agentTrace}
      notice={actionError || fetchError}
      onDismissNotice={actionError ? () => setActionError(null) : undefined}
    />
  );
}

function ResultNotice({ message, onDismiss }: { message: string | null; onDismiss?: () => void }) {
  if (!message) return null;
  return (
    <div
      role="alert"
      className="mx-auto flex max-w-[1400px] items-center justify-between gap-4 border-b border-accent-conflict/40 bg-bg-surface px-6 py-3 text-14 text-text-primary"
    >
      <span>{message}</span>
      {onDismiss && (
        <button type="button" onClick={onDismiss} className="shrink-0 px-3 py-2 text-text-secondary">
          关闭提示
        </button>
      )}
    </div>
  );
}

/* ====================================================== */
/* 结果页主布局: 顶栏 + (左 sidebar | 右内容) + 底栏           */
/* ====================================================== */
type SectionId = "overview" | "trace" | "contradictions" | "network" | "ai" | "papers" | "claims" | "matrix";

function ResultLayout({
  taskId,
  result,
  onRefresh,
  refreshing,
  onExport,
  exporting,
  agentRun,
  agentEvents,
  agentTrace,
  notice,
  onDismissNotice,
}: {
  taskId: string;
  result: AnalysisResult;
  onRefresh: () => void;
  refreshing: boolean;
  onExport: (fmt: ExportFormat, extras?: Parameters<typeof exportReport>[2]) => void;
  exporting: ExportFormat | null;
  agentRun: AgentRun;
  agentEvents: AgentEvent[];
  agentTrace: AgentTraceResponse | null;
  notice: string | null;
  onDismissNotice?: () => void;
}) {
  const [active, setActive] = useState<SectionId>("overview");

  // ============================================================
  // 把 AI 综述与研究方向建议的状态提升到这里 (Bug 1 修复)
  // 子组件 AiReview / RecommendationPanel 卸载时数据不丢失,
  // 切回 ai 板块仍能完整看到之前生成的内容.
  // ============================================================
  const [review, setReview] = useState<ReviewResponse | null>(() =>
    result.review
      ? {
          task_id: taskId,
          review: result.review,
          cached: true,
          elapsed_ms: result.review_meta?.elapsed_ms ?? 0,
          input_tokens: result.review_meta?.input_tokens ?? 0,
          output_tokens: result.review_meta?.output_tokens ?? 0,
          model: result.review_meta?.model ?? "",
        }
      : null,
  );
  const [recommendations, setRecommendations] = useState<{
    questions: Array<{
      title: string;
      desc: string;
      sources: string[];
      priority: "high" | "medium" | "low";
    }>;
    methods: Array<{
      title: string;
      desc: string;
      sources: string[];
      priority: "high" | "medium" | "low";
    }>;
  } | null>(result.recommendations ?? null);
  const [recommendMeta, setRecommendMeta] = useState<{
    ms: number;
    model: string;
  } | null>(
    result.recommendations?.meta
      ? {
          ms: result.recommendations.meta.elapsed_ms ?? 0,
          model: result.recommendations.meta.model ?? "",
        }
      : null,
  );

  // 包一层导出, 自动把当前 recommendations 注入请求体 (Bug 2 修复)
  const handleExport = (fmt: ExportFormat) => {
    onExport(fmt, { recommendations });
  };

  // 计算每个 section 的徽章数 (只算高置信度矛盾)
  const counts = useMemo(() => {
    let contradictPairs = 0;
    const n = result.claims.length;
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        const cell = result.matrix?.[i]?.[j];
        if (cell?.relation === "contradict" && cell.confidence >= 0.5) {
          contradictPairs++;
        }
      }
    }
    return {
      contradictions: contradictPairs,
      papers: result.papers.length,
      claims: result.claims.length,
    };
  }, [result]);

  // 切换板块时滚动到内容顶部
  const [sheet, setSheet] = useState(false);
  const [indexOpen, setIndexOpen] = useState(true);
  const onChangeSection = (id: SectionId) => {
    setActive(id);
    if (typeof window !== "undefined") {
      window.scrollTo({
        top: 0,
        behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
      });
    }
  };

  return (
    <Workspace
      current={taskId}
      title={taskId === "example" ? "示例报告" : "研究报告"}
      menu={<Sidebar active={active} onChange={onChangeSection} counts={counts} />}
      actions={
        <>
          {active === "overview" && result.papers.length > 0 && (
            <button
              className="index-toggle minor"
              aria-pressed={indexOpen}
              onClick={() => setIndexOpen(!indexOpen)}
            >
              <PanelRight size={16} />
              来源论文
            </button>
          )}
          <ReportActions
            onRefresh={onRefresh}
            refreshing={refreshing}
            onExport={handleExport}
            exporting={exporting}
            example={taskId === "example"}
          />
        </>
      }
    >
      <ResultNotice message={notice} onDismiss={onDismissNotice} />
      <Sources result={result}>
        <main
          className={
            "report-wrap" + (active === "overview" && indexOpen && result.papers.length ? " reading" : "")
          }
        >
          <div className="report-intro">
            <div className="report-kicker">
              <CheckCircle2 size={16} />
              {taskId === "example" ? "示例 · SciFact 历史运行" : "分析完成"}
              <span>·</span>
              {taskId === "example" ? "仅供演示" : formatDate(result.data_fetched_at)}
            </div>
            <h1>{result.query}</h1>
            <small>{SECTIONS.find((x) => x.id === active)?.label}</small>
            {active === "overview" && result.papers.length > 0 && (
              <button className="sheet-trigger" onClick={() => setSheet(true)}>
                <BookOpen size={16} />
                来源论文 · {result.papers.length}
              </button>
            )}
          </div>
          {sheet && (
            <Dialog drawer label="来源论文" onClose={() => setSheet(false)}>
              <PaperIndex result={result} />
            </Dialog>
          )}
          {active === "overview" && (
            <>
              <OverviewSection result={result} onChange={onChangeSection} />
              {indexOpen && <PaperIndex result={result} onMore={() => onChangeSection("papers")} />}
            </>
          )}
          {active === "trace" && (
            <div className="report-stack">
              {taskId === "example" ? (
                <ExampleTrace />
              ) : (
                <AgentTrace run={agentRun} events={agentEvents} trace={agentTrace} />
              )}
              <SearchHistory result={result} />
            </div>
          )}
          {active === "contradictions" && (
            <ContradictionCards claims={result.claims} matrix={result.matrix} papers={result.papers} />
          )}

          {active === "network" && (
            <DebateNetwork claims={result.claims} matrix={result.matrix} papers={result.papers} />
          )}

          {/* AI 板块: 始终保持挂载, 但仅在 active==="ai" 时显示.
           *  这样切走再切回, AiReview / RecommendationPanel 的内部 loading
           *  / error / tab 状态都不会被重置. 数据本身已经提升到
           *  ResultLayout 的 review / recommendations state, 即便组件被
           *  卸载也不会丢. */}
          <div className={active === "ai" ? "" : "hidden"} aria-hidden={active !== "ai"}>
            <AiInsightsSection
              taskId={taskId}
              query={result.query}
              claims={result.claims}
              matrix={result.matrix}
              papers={result.papers}
              review={review}
              onReviewLoaded={setReview}
              recommendations={recommendations}
              recommendMeta={recommendMeta}
              onRecommendLoaded={(data, meta) => {
                setRecommendations(data);
                setRecommendMeta(meta);
              }}
            />
          </div>

          {active === "papers" && (
            <PapersList papers={result.papers} claims={result.claims} matrix={result.matrix} />
          )}

          {active === "claims" && (
            <AllClaims
              result={result}
              audit={result.verification?.quote_audit}
              claims={result.claims}
              papers={result.papers}
              forceOpen
            />
          )}

          {active === "matrix" && (
            <section className="rounded-lg border border-border bg-bg-surface">
              <header className="border-b border-border px-6 py-4">
                <h2 className="text-17 font-medium">N × N 关系矩阵</h2>
                <p className="mt-1 text-11 text-text-muted">
                  每格是一对主张：陶土色=潜在矛盾、蓝紫色=支持、灰=无关。色阶为判定分数，不代表分歧强度或证据质量。
                </p>
              </header>
              <div className="bg-bg-inset">
                <ContradictionMatrix
                  claims={result.claims}
                  matrix={result.matrix}
                  paperTitleById={Object.fromEntries(result.papers.map((p) => [p.id, p.title]))}
                  papers={result.papers}
                />
              </div>
            </section>
          )}
        </main>
      </Sources>
    </Workspace>
  );
}

const SECTIONS = [
  { id: "overview", label: "概览", icon: LayoutDashboard },
  { id: "ai", label: "AI 智能解读", icon: Sparkles },
  { id: "papers", label: "论文列表", icon: BookOpen },
  { id: "claims", label: "全部主张", icon: FileText },
  { id: "contradictions", label: "核心矛盾", icon: MessagesSquare },
  { id: "network", label: "矛盾网络", icon: Network },
  { id: "matrix", label: "关系矩阵", icon: Grid2X2 },
  { id: "trace", label: "执行轨迹", icon: Workflow },
] as const;

function Sidebar({
  active,
  onChange,
  counts,
}: {
  active: SectionId;
  onChange: (id: SectionId) => void;
  counts: Partial<Record<SectionId, number>>;
}) {
  return (
    <nav aria-label="报告章节">
      {SECTIONS.map(({ id, label, icon: Icon }, i) => (
        <div key={id}>
          {(i === 0 || i === 4 || i === 7) && (
            <div className="nav-group">{i === 0 ? "研究报告" : i === 4 ? "证据关系" : "研究过程"}</div>
          )}
          <button
            aria-current={id === active ? "page" : undefined}
            className={"nav-item" + (id === active ? " active" : "")}
            onClick={() => onChange(id)}
          >
            <Icon />
            {label}
            {counts[id] !== undefined && <em>{counts[id]}</em>}
          </button>
        </div>
      ))}
    </nav>
  );
}

function ExampleTrace() {
  const [calls, setCalls] = useState<{ name: string; status: string }[]>([]);
  useEffect(() => {
    void import("@/lib/example.json").then((m) => setCalls(m.default.tools));
  }, []);
  return (
    <section className="report-box">
      <h2>历史工具调用</h2>
      <p>本次示例使用本地 SciFact 论文集。以下为实际调用记录，未保存完整事件流。</p>
      {calls.map((call, i) => (
        <div key={i} className="trace-line">
          <span>
            {i + 1} · {call.name}
          </span>
          <span className={call.status === "success" ? "text-brand" : "text-accent-conflict"}>
            {call.status === "success" ? "完成" : "失败"}
          </span>
        </div>
      ))}
    </section>
  );
}

function PaperIndex({ result, onMore }: { result: AnalysisResult; onMore?: () => void }) {
  const open = useSource();
  const { number } = usePreview();
  const rail = useRef<HTMLElement>(null);
  useEffect(() => {
    const list = rail.current;
    if (!number || !onMore || !list?.clientHeight) return;
    const row = list.querySelector<HTMLElement>("[data-preview=true]");
    if (!row) return;
    const top = row.offsetTop - list.scrollTop;
    if (top < 0 || top + row.offsetHeight > list.clientHeight) {
      list.scrollTop = row.offsetTop - Math.max(0, (list.clientHeight - row.offsetHeight) / 2);
    }
  }, [number, onMore]);
  if (!result.papers.length) return null;
  return (
    <aside className="paper-index" ref={rail}>
      {onMore && (
        <div className="section-line">
          <h2>
            <BookOpen size={17} />
            来源论文
          </h2>
          <button onClick={onMore}>
            全部 {result.papers.length}
            <ArrowRight size={14} />
          </button>
        </div>
      )}
      {result.papers.map((paper, i) => (
        <button
          className="index-row"
          data-preview={number === i + 1}
          key={paper.id}
          onClick={() => open(i + 1)}
        >
          <small>
            [{i + 1}] {[paper.source, paper.year].filter(Boolean).join(" · ")}
          </small>
          <span>{paper.title}</span>
        </button>
      ))}
    </aside>
  );
}
function OverviewSection({
  result,
  onChange,
}: {
  result: AnalysisResult;
  onChange: (id: SectionId) => void;
}) {
  const stats = result.stats;
  return (
    <div className="report-stack">
      <section className="stat-strip bg-bg-surface">
        {[
          ["论文", "papers", stats.papers_count],
          ["主张", "claims", stats.claims_count],
          ["潜在矛盾对", "contradictions", stats.contradict_pairs],
          ["支持关系对", "matrix", stats.support_pairs],
        ].map(([label, id, num]) => (
          <button key={id} onClick={() => onChange(id as SectionId)}>
            <span>{label}</span>
            <strong>{num}</strong>
          </button>
        ))}
      </section>
      {result.review && (
        <section className="report-box summary-box bg-bg-surface">
          <div className="section-line">
            <h2>
              <Sparkles size={18} />
              研究综述
            </h2>
            <button onClick={() => onChange("ai")}>
              研究建议
              <ArrowRight size={15} />
            </button>
          </div>
          <ReviewProse text={result.review} />
          <div className="summary-tail">摘要级草稿 · 点击引用编号核对来源，内容支持关系未核验</div>
        </section>
      )}
      <section className="report-box bg-bg-surface">
        <div className="section-line">
          <h2>主张分布</h2>
          <button onClick={() => onChange("claims")}>
            <Columns2 size={15} />
            对照主张
          </button>
        </div>
        <OpinionBar claims={result.claims} />
      </section>
      <VerificationSummary result={result} />
      <SearchHistory result={result} />
    </div>
  );
}

function SearchHistory({ result }: { result: AnalysisResult }) {
  const history = result.discovery;
  if (!history?.rounds.length) return null;
  const { plan, rounds, decision } = history;
  const intents = { initial: "首次检索", rewrite: "改写查询", supplement: "补充检索" };
  const strategies = {
    bm25: "BM25",
    fusion: "BM25 + 向量融合",
    hybrid: "融合 + 交叉编码器",
    semantic: "语义约束补查",
    medcpt: "MedCPT 精排",
    academic: "MedCPT 排名融合",
    guarded: "候选保护与补查",
    dynamic: "候选保护与补查 + 交叉编码器",
  };
  const feedback: Record<string, string> = {
    semantic_veto: "新候选与查询的相似度较低，保留原结果",
    pool_exhausted: "候选已全部纳入",
    channels_agree: "两路前列结果一致",
    no_anchor: "缺少原始关键词",
    no_supported_gap: "未发现有原始关键词支持的遗漏",
    protected_pool: "候选均受保护",
    no_refinement: "无可靠扩展词",
    no_gain: "新候选得分未超过原候选",
    bounded_update: "补查后更新候选",
  };
  const reasons: Record<string, string> = {
    model_stop: "模型主动停止",
    paper_limit: "达到论文上限",
    no_marginal_gain: "未获得新的有效候选",
    round_limit: "达到轮次上限",
    step_limit: "达到步骤上限",
  };
  return (
    <section className="rounded-lg border border-border bg-bg-surface p-6 text-14 text-text-secondary">
      <h2 className="text-17 text-text-primary">检索路径 · {rounds.length} 轮</h2>
      {plan.stop_when && <p className="mt-2">停止条件：{plan.stop_when}</p>}
      {plan.search_queries?.length ? (
        <details className="mt-3">
          <summary className="cursor-pointer">查看初始检索计划</summary>
          <ol className="mt-2 list-decimal space-y-1 break-words pl-5">
            {plan.search_queries.map((q) => (
              <li key={q}>{q}</li>
            ))}
          </ol>
        </details>
      ) : null}
      <ol className="mt-3 divide-y divide-border">
        {rounds.map((round, i) => (
          <li key={i} className="py-3">
            <p className="break-words font-medium text-text-primary">
              {i + 1}. {intents[round.intent]} · {round.query}
            </p>
            {round.reason && <p className="mt-1">{round.reason}</p>}
            <p className="mt-1 text-13">
              返回 {round.returned} · 重复 {round.duplicates} · 新增 {round.added} · 累计 {round.total}
            </p>
            {round.ranking && (
              <p className="mt-1 break-words text-12 text-text-muted">
                {strategies[round.ranking.mode]} · 候选 {round.ranking.candidates} · 重排{" "}
                {round.ranking.reranked}
                {round.ranking.feedback_terms?.length
                  ? " · 扩展词 " + round.ranking.feedback_terms.join(" / ")
                  : ""}
              </p>
            )}
            {!!round.off_topic && (
              <p className="mt-1 text-12">排除 {round.off_topic} 篇未命中原计划关键词的候选</p>
            )}
            {round.ranking?.feedback_stop && (
              <p className="mt-1 text-12">
                {feedback[round.ranking.feedback_stop]} · 保护 {round.ranking.protected} · 替换{" "}
                {round.ranking.swapped}
                {typeof round.ranking.semantic_vetoes === "number" &&
                  " · 语义拦截 " + round.ranking.semantic_vetoes}
                {round.ranking.reference_checked && " · 同时检查首个有结果的查询"}
              </p>
            )}
            {Object.keys(round.facet_counts).length > 0 && (
              <p className="mt-1 break-words text-12 text-text-muted">
                标题或摘要累计字面命中：
                {Object.entries(round.facet_counts)
                  .map(([key, count]) => key + " " + count + " 篇")
                  .join(" · ")}
              </p>
            )}
          </li>
        ))}
      </ol>
      {decision && (
        <p className="border-t border-border pt-3">
          {reasons[decision.reason] ?? "检索结束"}
          {decision.reason === "model_stop" && " · " + decision.summary}
        </p>
      )}
    </section>
  );
}

function VerificationSummary({ result }: { result: AnalysisResult }) {
  const verification = result.verification;
  const knownScope = verification?.verification_scope === "structure_only";
  const status = knownScope
    ? verification?.structure_valid === true
      ? "结构检查通过"
      : "结构检查需处理"
    : "结构检查状态未知（旧版或未提供）";
  const audit = verification?.quote_audit;
  const coverage = verification?.citation_coverage;
  const warnings = Array.isArray(verification?.warnings)
    ? verification.warnings.filter(
        (item): item is string => typeof item === "string" && !item.startsWith("仅检查引用编号"),
      )
    : [];
  return (
    <section
      aria-label="证据与核验状态"
      className="rounded-lg border border-border bg-bg-surface p-6 text-14 text-text-secondary"
    >
      <h2 className="mb-3 text-17 text-text-primary">证据与核验状态</h2>
      <p>{status} · 内容支持关系未核验 · 摘要级证据</p>
      <p className="mt-2">结构检查仅涉及引用编号与矩阵尺寸。</p>
      {typeof coverage === "number" && Number.isFinite(coverage) && (
        <p className="mt-2">被引论文占本次样本：{Math.round(coverage * 100)}%（不是结论证据覆盖率）</p>
      )}
      {audit && (
        <div className="mt-4 border-l-2 border-brand pl-4">
          <p className="font-medium text-text-primary">
            摘要原文定位 · {audit.matched}/{audit.total} 条主张
          </p>
          <p className="mt-1 text-13">
            首次命中 {audit.initial} 条 · 补查新增 {audit.matched - audit.initial} 条 · 待核对{" "}
            {audit.total - audit.matched} 条
          </p>
          <p className="mt-2 text-13">
            {["unavailable", "invalid_response"].includes(audit.repair_status) &&
              "模型补查失败，已保留首次结果。"}
            在「全部主张」中展开查看原文。逐字匹配无法判断结论是否准确。
          </p>
        </div>
      )}
      {warnings.length > 0 && (
        <ul className="mt-3 list-disc space-y-1 pl-5">
          {warnings.map((warning, i) => (
            <li key={i}>{warning}</li>
          ))}
        </ul>
      )}
    </section>
  );
}

/* ====================================================== */
/* 顶部栏                                                    */
/* ====================================================== */
function ReportActions({
  onRefresh,
  refreshing,
  onExport,
  exporting,
  example,
}: {
  onRefresh: () => void;
  refreshing: boolean;
  onExport: (format: ExportFormat) => void;
  exporting: ExportFormat | null;
  example: boolean;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      {!example && (
        <button
          className="icon"
          title="重新分析"
          aria-label="重新分析"
          disabled={refreshing}
          onClick={onRefresh}
        >
          <RefreshCw className={refreshing ? "animate-spin" : ""} />
        </button>
      )}
      <div
        className="relative"
        onBlur={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false);
        }}
        onKeyDown={(e) => {
          if (e.key === "Escape") setOpen(false);
        }}
      >
        <button
          className="primary export"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
          disabled={!!exporting}
        >
          <Download size={15} />
          {exporting ? "导出中" : "导出 ▾"}
        </button>
        {open && (
          <div className="export-menu">
            {(["md", "bib"] as const).map((f) => (
              <button
                key={f}
                onClick={() => {
                  setOpen(false);
                  onExport(f);
                }}
              >
                {f === "md" ? "Markdown 报告 (.md)" : "BibTeX 文献 (.bib)"}
              </button>
            ))}
          </div>
        )}
      </div>
    </>
  );
}

function AiInsightsSection({
  taskId,
  query,
  claims,
  matrix,
  papers,
  review,
  onReviewLoaded,
  recommendations,
  recommendMeta,
  onRecommendLoaded,
}: {
  taskId: string;
  query: string;
  claims: Claim[];
  matrix: Relation[][];
  papers: Paper[];
  /** 受控: 综述结果 (由父级 ResultLayout 持有) */
  review: ReviewResponse | null;
  onReviewLoaded: (resp: ReviewResponse) => void;
  /** 受控: 研究方向建议 + 元数据 */
  recommendations: {
    questions: Array<{ title: string; desc: string; sources: string[]; priority: "high" | "medium" | "low" }>;
    methods: Array<{ title: string; desc: string; sources: string[]; priority: "high" | "medium" | "low" }>;
  } | null;
  recommendMeta: { ms: number; model: string } | null;
  onRecommendLoaded: (
    data: NonNullable<AiInsightsRecommendations>,
    meta: { ms: number; model: string },
  ) => void;
}) {
  return (
    <section className="overflow-hidden rounded-lg border border-border bg-bg-surface">
      {/* 共享头部 */}
      <header className="border-b border-border px-6 py-4">
        <h2 className="text-17 font-medium text-text-primary">AI 智能解读</h2>
        <p className="mt-1 text-11 text-text-muted">基于本次分析自动生成的综述段落与研究方向建议</p>
      </header>

      {/* 上半: 综述段落 */}
      <div className="border-b border-border px-6 py-6">
        <AiReview taskId={taskId} embedded value={review} onLoaded={onReviewLoaded} />
      </div>

      {/* 研究方向建议 */}
      <div className="px-6 py-6">
        <RecommendationPanel
          query={query}
          claims={claims}
          matrix={matrix}
          papers={papers}
          embedded
          value={recommendations}
          meta={recommendMeta}
          onLoaded={onRecommendLoaded}
        />
      </div>
    </section>
  );
}

// 给 AiInsightsSection 抽个共享类型, 便于在父级 / 子级间通用
type AiInsightsRecommendations = {
  questions: Array<{ title: string; desc: string; sources: string[]; priority: "high" | "medium" | "low" }>;
  methods: Array<{ title: string; desc: string; sources: string[]; priority: "high" | "medium" | "low" }>;
} | null;

/* ====================================================== */
/* 模块 06 · 论文列表                                         */
/* ====================================================== */
type PapersTab = "all" | "high-contradict" | "core";

function PapersList({ papers, claims, matrix }: { papers: Paper[]; claims: Claim[]; matrix: Relation[][] }) {
  // 统计每篇论文参与的矛盾数, 为"高争议" tab 排序用
  const contradictByPaper = useMemo(() => {
    const counter = new Map<number, number>();
    const n = claims.length;
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        const cell = matrix?.[i]?.[j];
        if (!cell || cell.relation !== "contradict") continue;
        if (cell.confidence < 0.5) continue;
        const pi = claims[i].paper_id;
        const pj = claims[j].paper_id;
        counter.set(pi, (counter.get(pi) || 0) + 1);
        counter.set(pj, (counter.get(pj) || 0) + 1);
      }
    }
    return counter;
  }, [claims, matrix]);

  // 核心论文 = 引用数前 30%
  const coreSet = useMemo(() => {
    const sorted = papers
      .filter((p) => p.citation_count > 0)
      .sort((a, b) => b.citation_count - a.citation_count);
    const n = Math.max(1, Math.ceil(sorted.length * 0.3));
    return new Set(sorted.slice(0, n).map((p) => p.id));
  }, [papers]);

  const openSource = useSource();
  const [filter, setFilter] = useState("");
  const [tab, setTab] = useState<PapersTab>("all");
  const [sort, setSort] = useState<"citation" | "year">("citation");

  const shown = useMemo(() => {
    let list = [...papers];
    if (tab === "high-contradict") {
      list = list.filter((p) => (contradictByPaper.get(p.id) || 0) > 0);
      list.sort((a, b) => (contradictByPaper.get(b.id) || 0) - (contradictByPaper.get(a.id) || 0));
    } else if (tab === "core") {
      list = list.filter((p) => coreSet.has(p.id));
    }
    if (tab === "all" || tab === "core") {
      list.sort((a, b) => {
        if (sort === "citation") return b.citation_count - a.citation_count;
        return (b.year ?? 0) - (a.year ?? 0);
      });
    }
    const q = filter.trim().toLowerCase();
    return list.filter((p) => [p.title, ...p.authors, p.doi || ""].join(" ").toLowerCase().includes(q));
  }, [papers, tab, sort, contradictByPaper, coreSet, filter]);

  return (
    <section className="rounded-lg border border-border bg-bg-surface">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-6 py-4">
        <div className="flex flex-wrap items-center gap-3">
          <h2 className="text-17 font-medium">论文列表</h2>
          <input
            aria-label="筛选论文"
            type="search"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            className="w-48 max-w-full rounded border border-border px-3 py-1.5 text-13"
            placeholder="标题、作者或 DOI"
          />
        </div>
        <div className="flex flex-wrap items-center gap-2 text-12">
          <div className="flex items-center rounded border border-border bg-bg-elevated p-1">
            <TabChip current={tab} value="all" onClick={setTab}>
              全部 · {papers.length}
            </TabChip>
            <TabChip current={tab} value="high-contradict" onClick={setTab}>
              高争议
            </TabChip>
            <TabChip current={tab} value="core" onClick={setTab}>
              核心
            </TabChip>
          </div>
          <select
            value={sort}
            onChange={(e) => setSort(e.target.value as "citation" | "year")}
            className="rounded border border-border bg-bg-elevated px-2 py-1 text-12 text-text-secondary"
          >
            <option value="citation">按引用数</option>
            <option value="year">按年份</option>
          </select>
        </div>
      </header>

      <ul className="divide-y divide-border">
        {shown.length === 0 && (
          <li className="px-6 py-10 text-center text-13 text-text-muted">此筛选条件下没有论文。</li>
        )}
        {shown.map((p) => {
          const conflictN = contradictByPaper.get(p.id) || 0;
          return (
            <li key={p.id} className="relative px-6 py-4">
              {conflictN > 0 && (
                <span aria-hidden className="absolute left-0 top-0 h-full w-[2px] bg-accent-conflict" />
              )}
              <div className="flex items-start justify-between gap-4">
                <div className="min-w-0">
                  <button className="paper-link" onClick={() => openSource(papers.indexOf(p) + 1)}>
                    [{papers.indexOf(p) + 1}] {p.title}
                  </button>
                  <div className="mt-1 text-12 text-text-muted">
                    {[
                      (p.authors || []).slice(0, 4).join(", ") + (p.authors?.length > 4 ? " 等" : ""),
                      p.year,
                      p.source,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </div>
                  <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-11 text-text-muted">
                    <span className="num">
                      {p.source === "SciFact" || p.citation_count == null ? (
                        "引用数据未收录"
                      ) : (
                        <>
                          被引 <span className="text-text-primary">{p.citation_count}</span>
                        </>
                      )}
                    </span>
                    {conflictN > 0 && (
                      <span>
                        参与 <span className="num text-accent-conflict">{conflictN}</span> 对矛盾
                      </span>
                    )}
                    {coreSet.has(p.id) && <span className="text-accent-support">核心论文</span>}
                  </div>
                </div>

                {paperUrl(p) && (
                  <a
                    href={paperUrl(p)!}
                    target="_blank"
                    rel="noreferrer"
                    className="shrink-0 rounded border border-border px-2.5 py-1 text-11 text-text-secondary transition-colors hover:border-border-strong hover:text-text-primary"
                  >
                    打开 ↗
                  </a>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function TabChip<T extends string>({
  current,
  value,
  onClick,
  children,
}: {
  current: T;
  value: T;
  onClick: (v: T) => void;
  children: React.ReactNode;
}) {
  const active = current === value;
  return (
    <button
      type="button"
      onClick={() => onClick(value)}
      className={`rounded-sm px-3 py-1 text-12 transition-colors ${
        active ? "bg-brand/15 text-brand" : "text-text-secondary hover:bg-bg-inset hover:text-text-primary"
      }`}
    >
      {children}
    </button>
  );
}

function paperUrl(p: Paper): string | null {
  if (p.doi) return `https://doi.org/${p.doi}`;
  if (p.url && /^https?:\/\//i.test(p.url)) return p.url;
  return null;
}

/* ====================================================== */
/* 模块 07 · 所有主张 (默认折叠)                              */
/* ====================================================== */
function AllClaims({
  result,
  audit,
  claims,
  papers,
  forceOpen = false,
}: {
  result: AnalysisResult;
  audit?: QuoteAudit;
  claims: Claim[];
  papers: Paper[];
  /** sidebar 单板块视图下置 true, 默认展开且隐藏折叠按钮 */
  forceOpen?: boolean;
}) {
  const [selected, setSelected] = useState<number[]>([]);
  const toggle = (i: number) =>
    setSelected((prev) => (prev.includes(i) ? prev.filter((x) => x !== i) : [...prev, i].slice(-2)));
  const [open, setOpen] = useState(forceOpen);
  const paperById = useMemo(() => {
    const m = new Map<number, Paper>();
    papers.forEach((p) => m.set(p.id, p));
    return m;
  }, [papers]);

  const dirColor: Record<string, string> = {
    positive: "text-accent-support",
    negative: "text-accent-conflict",
    neutral: "text-text-secondary",
  };
  const dirLabel: Record<string, string> = {
    positive: "支持",
    negative: "反对",
    neutral: "中立",
  };

  const showList = forceOpen || open;
  return (
    <section className="rounded-lg border border-border bg-bg-surface">
      {forceOpen ? (
        <header className="border-b border-border px-6 py-4">
          <h2 className="text-17 font-medium">
            全部主张 · <span className="num">{claims.length}</span> 条
          </h2>
          <p className="mt-1 text-11 text-text-muted">
            按抽取顺序展示, 颜色标注每条主张的方向 (支持 / 反对 / 中立)
          </p>
        </header>
      ) : (
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          className="flex w-full items-center justify-between px-6 py-4 text-left transition-colors hover:bg-bg-elevated/30"
        >
          <h2 className="text-17 font-medium">
            全部主张 · <span className="num">{claims.length}</span> 条
          </h2>
          <span className="text-12 text-text-muted">{open ? "收起 ▴" : "展开 ▾"}</span>
        </button>
      )}
      {showList && claims.length > 1 && <Compare result={result} selected={selected} toggle={toggle} />}
      {showList && (
        <ol className={`divide-y divide-border ${forceOpen ? "" : "border-t border-border"}`}>
          {claims.map((c, i) => {
            const paper = paperById.get(c.paper_id);
            const match = audit?.matches[c.id];
            return (
              <li key={c.id} className="px-6 py-4">
                <div className="flex items-baseline gap-3">
                  {claims.length > 1 && (
                    <input
                      className="claim-select"
                      type="checkbox"
                      aria-label={"选择主张 " + (i + 1)}
                      checked={selected.includes(i)}
                      disabled={selected.length === 2 && !selected.includes(i)}
                      onChange={() => toggle(i)}
                    />
                  )}
                  <span className="num text-12 text-text-muted">#{i + 1}</span>
                  <span
                    className={`text-11 uppercase tracking-label ${dirColor[c.direction] || "text-text-secondary"}`}
                  >
                    {dirLabel[c.direction] || c.direction}
                  </span>
                </div>
                <p className="mt-2 text-14 text-text-primary">{c.conclusion}</p>
                <p className="mt-2 text-12 text-text-muted">
                  主题: {c.subject} · 干预: {c.intervention}
                </p>
                {audit &&
                  (match ? (
                    <details className="mt-3 rounded border border-border px-3 py-2 text-13 text-text-secondary">
                      <summary className="cursor-pointer">
                        查看摘要原文 · {match.source === "repair" ? "补查命中" : "首次命中"}
                      </summary>
                      <blockquote className="mt-3 whitespace-pre-wrap break-words border-l-2 border-brand pl-3 leading-relaxed">
                        {match.text}
                      </blockquote>
                      <p className="mt-2 text-12">仅确认文字出现在摘要中，请核对研究条件与结论方向。</p>
                    </details>
                  ) : (
                    <p className="mt-2 text-13 text-accent-conflict">未定位到摘要原文，需人工核对</p>
                  ))}
                {paper && (
                  <p className="mt-1 text-11 text-text-muted">
                    <span className="italic">{paper.title}</span>
                    {paper.year ? <span className="num"> · {paper.year}</span> : null}
                  </p>
                )}
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}

/* ====================================================== */
/* Pending / Skeleton / Error                               */
/* ====================================================== */
function PendingScreen({
  query,
  run,
  events,
  trace,
  onSubmitInput,
  onCancel,
  onRetry,
}: {
  query?: string;
  run: AgentRun;
  events: AgentEvent[];
  trace: AgentTraceResponse | null;
  onSubmitInput: (content: string) => Promise<void>;
  onCancel: () => Promise<void>;
  onRetry: () => Promise<void>;
}) {
  return (
    <div className="report-wrap tracking-run">
      <div className="mx-auto w-full">
        <div className="mb-6">
          <h1 className="mt-2 text-24 font-medium">
            {run.status === "waiting_input"
              ? "需要补充信息"
              : run.status === "failed"
                ? "研究未完成"
                : run.status === "cancelled"
                  ? "任务已取消"
                  : run.status === "completed"
                    ? "正在整理报告"
                    : run.status === "queued"
                      ? "等待开始"
                      : "正在分析"}
          </h1>
          <p className="mt-2 break-words text-text-secondary">{query}</p>
        </div>
        <AgentTrace
          run={run}
          events={events}
          trace={trace}
          onSubmitInput={onSubmitInput}
          onCancel={onCancel}
          onRetry={onRetry}
        />
      </div>
    </div>
  );
}

function SkeletonScreen({ taskId }: { taskId: string }) {
  return (
    <div className="mx-auto flex min-h-[70vh] max-w-2xl flex-col items-start justify-center px-6">
      <div className="eyebrow">task {taskId.slice(0, 8)}</div>
      <h1 className="mt-2 text-24 font-medium">正在连接任务 ...</h1>
      <p className="mt-2 text-13 text-text-secondary">稍等片刻</p>
    </div>
  );
}

function ErrorScreen({ message, backHref = "/" }: { message: string; backHref?: string }) {
  return (
    <div className="mx-auto flex min-h-[70vh] max-w-2xl flex-col items-start justify-center px-6">
      <div className="eyebrow text-accent-conflict">error</div>
      <h1 className="mt-2 text-24 font-medium">出错了</h1>
      <p className="mt-3 text-13 text-text-secondary">{message}</p>
      <Link
        href={backHref}
        className="mt-6 rounded border border-border px-3 py-1.5 text-12 text-text-secondary transition-colors hover:border-border-strong hover:text-text-primary"
      >
        返回首页
      </Link>
    </div>
  );
}

function formatDate(iso: string): string {
  if (!iso) return "—";
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    return d.toLocaleString("zh-CN", {
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return iso;
  }
}
