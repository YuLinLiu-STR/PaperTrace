"use client";

import { FormEvent, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Circle,
  Clock3,
  Loader2,
  RotateCcw,
  Send,
  Square,
  Wrench,
  XCircle,
} from "lucide-react";
import type { AgentEvent, AgentPhase, AgentRun, AgentTraceResponse } from "@/lib/api";

const PHASES: Array<{ id: AgentPhase; label: string }> = [
  { id: "plan", label: "规划" },
  { id: "discover", label: "检索" },
  { id: "extract", label: "抽取" },
  { id: "analyze", label: "分析" },
  { id: "synthesize", label: "综合" },
  { id: "verify", label: "检查" },
  { id: "finalize", label: "汇总" },
];

function timestamp(iso: string) {
  // SQLite may return the backend's UTC times without an explicit offset.
  return Date.parse(/(Z|[+-]\d\d:\d\d)$/i.test(iso) ? iso : iso + "Z");
}

function Elapsed({ run }: { run: AgentRun }) {
  const live = ["queued", "running", "waiting_input"].includes(run.status);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!live) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [live]);
  const seconds = Math.floor(((live ? now : timestamp(run.updated_at)) - timestamp(run.created_at)) / 1000);
  if (!Number.isFinite(seconds) || seconds < 0) return null;
  const hours = Math.floor(seconds / 3600);
  const clock = [...(hours ? [hours] : []), Math.floor(seconds / 60) % 60, seconds % 60]
    .map((n) => String(n).padStart(2, "0"))
    .join(":");
  return (
    <span title="自任务创建起，含排队和等待补充的时间">
      总耗时 <b>{clock}</b>
    </span>
  );
}

interface Props {
  run: AgentRun;
  events: AgentEvent[];
  trace?: AgentTraceResponse | null;
  onSubmitInput?: (content: string) => Promise<void>;
  onCancel?: () => Promise<void>;
  onRetry?: () => Promise<void>;
}

export default function AgentTrace({ run, events, trace, onSubmitInput, onCancel, onRetry }: Props) {
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState<"input" | "cancel" | "retry" | null>(null);
  const currentIndex = PHASES.findIndex((phase) => phase.id === run.current_phase);
  const recentEvents = useMemo(() => events.slice().reverse(), [events]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const value = input.trim();
    if (!value || !onSubmitInput) return;
    setBusy("input");
    try {
      await onSubmitInput(value);
      setInput("");
    } catch {
      // Parent displays the request error. Keep the user's input for retry.
    } finally {
      setBusy(null);
    }
  };

  const runAction = async (kind: "cancel" | "retry", action?: () => Promise<void>) => {
    if (!action) return;
    setBusy(kind);
    try {
      await action();
    } catch {
      // Parent displays the request error without replacing this panel.
    } finally {
      setBusy(null);
    }
  };

  return (
    <section className="run-sheet bg-bg-surface">
      <header className="flex flex-wrap items-start justify-between gap-4 border-b border-border px-5 py-4">
        <div>
          <h2 className="text-17 font-medium text-text-primary">
            {run.status === "completed"
              ? "执行轨迹"
              : run.status === "queued"
                ? "等待工作进程"
                : PHASES[currentIndex]?.label + " · 第 " + (currentIndex + 1) + " / 7 阶段"}
          </h2>
          <p role="status" className="mt-1 text-14 text-text-secondary">
            {run.progress}
          </p>
        </div>
        <div className="flex items-center gap-2">
          {(run.status === "queued" || run.status === "running" || run.status === "waiting_input") &&
            onCancel && (
              <button
                type="button"
                onClick={() => runAction("cancel", onCancel)}
                disabled={busy !== null}
                className="inline-flex h-8 items-center gap-2 rounded-sm border border-border px-3 text-12 text-text-secondary transition-colors hover:border-border-strong hover:text-text-primary disabled:opacity-50"
              >
                {busy === "cancel" ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Square className="h-3.5 w-3.5" />
                )}
                取消
              </button>
            )}
          {run.status === "failed" && onRetry && (
            <button
              type="button"
              onClick={() => runAction("retry", onRetry)}
              disabled={busy !== null}
              className="inline-flex h-8 items-center gap-2 rounded-sm bg-brand px-3 text-12 font-medium text-white disabled:opacity-50"
            >
              {busy === "retry" ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <RotateCcw className="h-3.5 w-3.5" />
              )}
              重试
            </button>
          )}
        </div>
      </header>

      <div className="trace-stats">
        <Elapsed run={run} />
        <span>
          决策步骤 <b>{run.step_count}</b>
        </span>
        <span>
          工具调用 <b>{trace?.tool_calls.length ?? "—"}</b>
        </span>
        <span title="仅统计决策步骤，不含工具内部调用">
          决策 Token <b>{run.token_usage.toLocaleString()}</b>
        </span>
      </div>
      <div className="trace-body grid gap-0 lg:grid-cols-[180px_minmax(0,1fr)]">
        <ol className="border-b border-border p-3 lg:border-b-0 lg:border-r">
          {PHASES.map((phase, index) => {
            const state = phaseState(run, index, currentIndex);
            return (
              <li
                key={phase.id}
                aria-current={phase.id === run.current_phase ? "step" : undefined}
                className="flex min-h-10 items-center gap-3 px-2 py-1.5"
              >
                <span className="stage-point">
                  <PhaseIcon state={state} />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="text-12 text-text-primary">{phase.label}</div>
                  <div className="mt-0.5 text-12 text-text-muted">
                    {run.status === "queued"
                      ? "待执行"
                      : {
                          active: "进行中",
                          waiting: "等待补充",
                          failed: "失败",
                          cancelled: "已取消",
                          pending: "待执行",
                          completed: "已完成",
                        }[state]}
                  </div>
                </div>
              </li>
            );
          })}
        </ol>

        <div className="min-w-0 p-5">
          {run.status === "waiting_input" && run.pending_question && onSubmitInput && (
            <form onSubmit={submit} className="mb-5 border-b border-border pb-5">
              <label htmlFor="agent-input" className="text-12 font-medium text-text-primary">
                {run.pending_question}
              </label>
              <div className="mt-3 flex gap-2">
                <input
                  id="agent-input"
                  value={input}
                  onChange={(event) => setInput(event.target.value)}
                  className="h-9 min-w-0 flex-1 rounded-sm border border-border bg-bg-inset px-3 text-12 text-text-primary outline-none focus:border-brand"
                  maxLength={1000}
                />
                <button
                  type="submit"
                  disabled={!input.trim() || busy !== null}
                  title="提交补充信息"
                  className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-sm bg-brand text-white disabled:opacity-40"
                >
                  {busy === "input" ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Send className="h-4 w-4" />
                  )}
                </button>
              </div>
            </form>
          )}

          {(run.status === "failed" || run.status === "cancelled") && (
            <div className="mb-5 flex gap-3 border-b border-border pb-5 text-12">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-accent-conflict" />
              <div>
                <div className="text-text-primary">
                  {run.status === "cancelled" ? "任务已取消" : run.error_message || "任务失败"}
                </div>
                {run.error_code && <div className="num mt-1 text-12 text-text-muted">{run.error_code}</div>}
              </div>
            </div>
          )}

          <div className="trace-focus">
            <h3>{run.status === "completed" ? "最后一次更新" : "最新进展"}</h3>
            <p>{recentEvents[0]?.message || run.progress || "等待首个事件"}</p>
            {trace?.steps.at(-1)?.action_summary && <p>{trace.steps.at(-1)?.action_summary}</p>}
          </div>
          <details className="trace-detail">
            <summary>决策步骤 · {trace?.steps.length ?? 0}</summary>
            {trace?.steps.map((step) => (
              <div className="trace-step" key={step.id}>
                <strong>
                  #{step.sequence} · {PHASES.find((x) => x.id === step.phase)?.label ?? step.phase}
                </strong>
                <p>{step.action_summary}</p>
                <small>
                  {step.model_name || "运行时"} · {step.input_tokens + step.output_tokens} Token
                </small>
              </div>
            ))}
          </details>
          <details className="trace-detail">
            <summary>事件记录 · {events.length}</summary>
            <div>
              <div className="mt-3 space-y-3">
                {recentEvents.length === 0 ? (
                  <p className="text-12 text-text-muted">等待首个事件</p>
                ) : (
                  recentEvents.map((event) => (
                    <div key={event.sequence} className="flex gap-3">
                      <Clock3 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-text-muted" />
                      <div className="min-w-0">
                        <div className="text-12 text-text-secondary">{event.message}</div>
                        <div className="num mt-1 text-12 text-text-muted">
                          {event.phase || "run"} · #{event.sequence}
                        </div>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          </details>
          <details className="trace-detail">
            <summary>工具调用 · {trace?.tool_calls.length ?? 0}</summary>
            <div>
              <div className="mt-3 space-y-3">
                {!trace || trace.tool_calls.length === 0 ? (
                  <p className="text-12 text-text-muted">暂无工具调用</p>
                ) : (
                  trace.tool_calls
                    .slice()
                    .reverse()
                    .map((call) => (
                      <div key={call.id} className="flex gap-3">
                        <Wrench className="mt-0.5 h-3.5 w-3.5 shrink-0 text-brand" />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-3">
                            <span className="num truncate text-12 text-text-primary">{call.tool_name}</span>
                            <span className="num shrink-0 text-12 text-text-muted">{call.duration_ms}ms</span>
                          </div>
                          <p className="mt-1 break-words text-12 text-text-muted">
                            {call.status === "failed"
                              ? "调用失败 · " + (call.error_code || "等待处理")
                              : call.result_summary || call.status}
                          </p>
                        </div>
                      </div>
                    ))
                )}
              </div>
            </div>
          </details>
        </div>
      </div>
    </section>
  );
}

function phaseState(run: AgentRun, index: number, currentIndex: number) {
  if (run.status === "queued") return "pending" as const;
  if (run.status === "completed") return "completed" as const;
  if (index < currentIndex) return "completed" as const;
  if (index > currentIndex) return "pending" as const;
  if (run.status === "failed") return "failed" as const;
  if (run.status === "cancelled") return "cancelled" as const;
  if (run.status === "waiting_input") return "waiting" as const;
  return "active" as const;
}

function PhaseIcon({
  state,
}: {
  state: "completed" | "pending" | "failed" | "cancelled" | "waiting" | "active";
}) {
  if (state === "completed") return <CheckCircle2 className="h-4 w-4 text-accent-support" />;
  if (state === "failed") return <XCircle className="h-4 w-4 text-[#b43743]" />;
  if (state === "cancelled") return <Square className="h-4 w-4 text-text-muted" />;
  if (state === "waiting") return <Clock3 className="h-4 w-4 text-accent-conflict" />;
  if (state === "active") return <Loader2 className="h-4 w-4 animate-spin text-brand" />;
  return <Circle className="h-4 w-4 text-text-muted" />;
}
