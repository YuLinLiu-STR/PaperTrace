"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowUp,
  ArrowUpLeft,
  ArrowUpRight,
  BookOpenText,
  Brain,
  Columns2,
  Scale,
  BookOpen,
  ChevronDown,
  Dna,
  Globe2,
  Leaf,
  LoaderCircle,
  MessagesSquare,
  Moon,
  RefreshCw,
  SlidersHorizontal,
  Wind,
  X,
} from "lucide-react";
import Workspace, { remember } from "@/components/Workspace";
import { startAnalysis } from "@/lib/api";

const prompts = [
  { icon: Brain, field: "人工智能", question: "检索增强能减少大模型的幻觉吗？" },
  { icon: Moon, field: "认知科学", question: "睡眠不足会如何影响工作记忆与注意力？" },
  { icon: Leaf, field: "环境科学", question: "城市绿地能否缓解居民的长期心理压力？" },
  { icon: MessagesSquare, field: "组织行为", question: "远程办公对知识工作者的生产力有何影响？" },
  { icon: Dna, field: "生命科学", question: "运动强度与健康老龄化之间有什么关联？" },
  { icon: Wind, field: "能源研究", question: "海上风电场如何影响周边海洋生态系统？" },
];

const templates = [
  { icon: Columns2, field: "比较方法", question: "在【应用场景】中，【方法 A】与【方法 B】的效果有何差异？" },
  {
    icon: Scale,
    field: "核对争议",
    question: "关于【研究主张】，哪些研究支持或质疑它？研究条件有哪些差异？",
  },
  { icon: BookOpen, field: "梳理进展", question: "【研究领域】有哪些主要方法？现有证据还存在哪些局限？" },
];
const placeholder = /【(?:应用场景|方法 A|方法 B|研究主张|研究领域)】/;
export default function HomePage() {
  const [query, setQuery] = useState("");
  const [limit, setLimit] = useState(20);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [templateMode, setTemplateMode] = useState(false);
  const [group, setGroup] = useState(0);
  const [panel, setPanel] = useState<"limit" | "sources" | null>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const router = useRouter();
  function fill(value: string) {
    setPanel(null);
    setError("");
    setQuery(value);
    input.current?.focus();
    const match = placeholder.exec(value);
    if (match)
      requestAnimationFrame(() =>
        input.current?.setSelectionRange(match.index, match.index + match[0].length),
      );
  }
  async function submit() {
    const q = query.trim();
    if (!q || busy || placeholder.test(q)) {
      input.current?.focus();
      return;
    }
    setBusy(true);
    setError("");
    setPanel(null);
    try {
      const { task_id } = await startAnalysis(q, limit);
      remember(task_id, q, limit);
      router.push("/result/" + encodeURIComponent(task_id));
    } catch (e) {
      setError(e instanceof Error ? e.message : "暂时无法创建研究，请稍后重试。");
      setBusy(false);
    }
  }
  return (
    <Workspace
      onNew={() => {
        fill("");
        setLimit(20);
      }}
      actions={
        <Link className="example" href="/result/example">
          <BookOpenText />
          查看示例报告
          <ArrowUpRight />
        </Link>
      }
    >
      <main className="welcome">
        <section className="home-center">
          <h1>
            Paper<span>Trace</span>
          </h1>
          <p className="intro">探索学术文献，追溯每个结论的依据</p>
          <form
            className="composer"
            aria-busy={busy}
            onSubmit={(e) => {
              e.preventDefault();
              submit();
            }}
            onBlur={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget)) setPanel(null);
            }}
            onKeyDown={(e) => {
              if (e.key === "Escape") setPanel(null);
            }}
          >
            <textarea
              aria-label="研究问题"
              placeholder="提出研究问题，或输入中英文关键词…"
              ref={input}
              rows={2}
              maxLength={300}
              disabled={busy}
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setError("");
              }}
              onKeyDown={(e) => {
                if (!e.nativeEvent.isComposing && e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  submit();
                }
              }}
            />
            <div className="composer-controls">
              <button
                type="button"
                className="source-btn"
                aria-expanded={panel === "sources"}
                onClick={() => setPanel(panel === "sources" ? null : "sources")}
              >
                <Globe2 />
                学术来源
                <ChevronDown />
              </button>
              <button
                type="button"
                className="limit-btn"
                aria-expanded={panel === "limit"}
                onClick={() => setPanel(panel === "limit" ? null : "limit")}
              >
                <SlidersHorizontal />
                最多 {limit} 篇<ChevronDown />
              </button>
              {!!query && <small>{query.length}/300</small>}
              <button
                type="submit"
                className="primary go"
                title={busy ? "正在创建研究" : "开始研究 (Enter)"}
                disabled={busy || !query.trim() || placeholder.test(query)}
                aria-label={busy ? "正在创建研究" : "开始研究"}
              >
                {busy ? (
                  <LoaderCircle className="animate-spin" />
                ) : (
                  <>
                    <span>开始研究</span>
                    <ArrowUp />
                  </>
                )}
              </button>
            </div>
            {panel === "sources" && (
              <aside className="popover" tabIndex={-1}>
                <strong>
                  <Globe2 size={16} />
                  学术来源
                </strong>
                <p>优先在 OpenAlex 检索，未找到论文或请求失败时自动尝试 arXiv。</p>
                <p>分析依据为论文摘要，结论请对照原文复核。</p>
              </aside>
            )}
            {panel === "limit" && (
              <aside className="popover adjust" tabIndex={-1}>
                <strong>
                  论文数量上限 <span>{limit} 篇</span>
                </strong>
                <input
                  type="range"
                  aria-label="论文数量上限"
                  min="1"
                  max="50"
                  value={limit}
                  onChange={(e) => setLimit(+e.target.value)}
                />
                <div>
                  {[5, 10, 20, 30, 50].map((v) => (
                    <button
                      type="button"
                      key={v}
                      aria-pressed={limit === v}
                      onClick={() => {
                        setLimit(v);
                        setPanel(null);
                      }}
                    >
                      {v}
                    </button>
                  ))}
                </div>
                <p>论文越多，分析时间和模型用量通常越高。</p>
              </aside>
            )}
          </form>
          {placeholder.test(query) && (
            <p className="template-note" role="status">
              请替换【】内的内容后再开始研究。
            </p>
          )}
          {error && (
            <div className="home-error" role="alert">
              {error}
              <button className="icon" type="button" aria-label="关闭提示" onClick={() => setError("")}>
                <X />
              </button>
            </div>
          )}
          <div className="ideas-head">
            <div className="idea-modes" data-templates={templateMode} role="group" aria-label="研究起点">
              <button aria-pressed={!templateMode} onClick={() => setTemplateMode(false)}>
                推荐问题
              </button>
              <button aria-pressed={templateMode} onClick={() => setTemplateMode(true)}>
                研究模板
              </button>
            </div>
            {!templateMode && (
              <button onClick={() => setGroup(1 - group)}>
                <RefreshCw />
                换一组
              </button>
            )}
          </div>
          <div className="ideas" key={templateMode ? "templates" : group}>
            {(templateMode ? templates : prompts.slice(3 * group, 3 * group + 3)).map(
              ({ icon: Icon, field, question }) => (
                <button
                  key={field}
                  disabled={busy}
                  className="idea"
                  aria-pressed={query === question}
                  onClick={() => fill(question)}
                >
                  <span>
                    <Icon />
                    {field}
                  </span>
                  <strong>{question}</strong>
                  <ArrowUpLeft />
                </button>
              ),
            )}
          </div>
        </section>
        <div className="footnote">AI 生成的研究内容仅供参考，请核对引用来源。</div>
      </main>
    </Workspace>
  );
}
