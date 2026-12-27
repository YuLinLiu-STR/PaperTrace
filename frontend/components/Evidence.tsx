"use client";
import { createContext, useContext, useState, type ReactNode } from "react";
import { ArrowUpRight, BookOpenText, Columns2, X } from "lucide-react";
import type { AnalysisResult } from "@/lib/api";
import { Dialog } from "./Workspace";

const PreviewContext = createContext<{ number: number; highlight: (n: number) => void }>({
  number: 0,
  highlight: () => {},
});
export function usePreview() {
  return useContext(PreviewContext);
}

const SourceContext = createContext<(n: number) => void>(() => {});
export function useSource() {
  return useContext(SourceContext);
}

export function Sources({ result, children }: { result: AnalysisResult; children: ReactNode }) {
  const [preview, highlight] = useState(0);
  const [number, open] = useState(0);
  const paper = result.papers[number - 1];
  const findings = result.claims.filter((c) => c.paper_id === paper?.id);
  const link = paper?.doi ? "https://doi.org/" + paper.doi : paper?.url;
  return (
    <SourceContext.Provider value={open}>
      <PreviewContext.Provider value={{ number: preview, highlight }}>{children}</PreviewContext.Provider>
      {number > 0 && (
        <Dialog drawer label={"引用来源 [" + number + "]"} onClose={() => open(0)}>
          {paper ? (
            <article className="evidence">
              <div className="source-meta">
                {[paper.source, paper.year, paper.authors.slice(0, 3).join(", ")].filter(Boolean).join(" · ")}
              </div>
              <h3>{paper.title}</h3>
              {link && /^https?:\/\//i.test(link) && (
                <a target="_blank" rel="noreferrer" href={link}>
                  前往论文
                  <ArrowUpRight size={14} />
                </a>
              )}
              <details>
                <summary>展开论文摘要</summary>
                <p>{paper.abstract || "未收录摘要"}</p>
              </details>
              <h4>
                <BookOpenText size={17} />
                这篇论文中的主张 · {findings.length}
              </h4>
              <p className="text-13 text-text-muted">
                以下是同一来源的抽取结果，请对照原文判断其是否支持综述。
              </p>
              {findings.map((c) => (
                <div key={c.id} className="finding">
                  <b>{c.conclusion}</b>
                  <blockquote>
                    {result.verification?.quote_audit?.matches[c.id]?.text || "没有可核对的原文片段"}
                  </blockquote>
                </div>
              ))}
            </article>
          ) : (
            <p>当前样本没有这个编号的论文，请检查引用。</p>
          )}
        </Dialog>
      )}
    </SourceContext.Provider>
  );
}

export function Compare({
  result,
  selected,
  toggle,
}: {
  result: AnalysisResult;
  selected: number[];
  toggle: (i: number) => void;
}) {
  const [show, setShow] = useState(false);
  const cell = result.matrix?.[selected[0]]?.[selected[1]];
  const relation =
    !cell || !cell.confidence
      ? "尚无可靠判定"
      : cell.relation === "support"
        ? "可能支持"
        : cell.relation === "contradict"
          ? "潜在矛盾"
          : "未发现直接关系";
  return (
    <>
      <div className="compare-bar">
        <span>
          {selected.length ? "已选择 " + selected.length + " / 2 条" : "勾选两条主张，比较研究条件和摘要原文"}
        </span>
        {selected.length > 0 && (
          <button className="icon" title="清空选择" onClick={() => selected.forEach(toggle)}>
            <X />
          </button>
        )}
        <button className="primary" disabled={selected.length !== 2} onClick={() => setShow(true)}>
          <Columns2 size={16} />
          并排对照
        </button>
      </div>
      {show && (
        <Dialog wide label="主张对照" onClose={() => setShow(false)}>
          <div className="relation">
            <strong>{relation}</strong> · 模型判定，需人工核对{cell?.reason && <p>{cell.reason}</p>}
          </div>
          <div className="compare-grid">
            {selected.map((i) => {
              const claim = result.claims[i];
              const paper = result.papers.find((p) => p.id === claim.paper_id);
              return (
                <article key={i} className="evidence">
                  <div className="source-meta">
                    主张 #{i + 1} · {paper?.year ?? "年份未知"}
                  </div>
                  <h3>{claim.conclusion}</h3>
                  <h4>研究对象</h4>
                  <p>{claim.subject}</p>
                  <h4>干预或变量</h4>
                  <p>{claim.intervention}</p>
                  <h4>摘要原文</h4>
                  <blockquote>
                    {result.verification?.quote_audit?.matches[claim.id]?.text || "未定位到摘要原文"}
                  </blockquote>
                  <h4>来源</h4>
                  <p>{paper?.title ?? "来源缺失"}</p>
                </article>
              );
            })}
          </div>
        </Dialog>
      )}
    </>
  );
}
