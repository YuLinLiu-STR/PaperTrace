"use client";

import Link from "next/link";
import Image from "next/image";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import {
  ArrowUpRight,
  Bookmark,
  Check,
  CircleHelp,
  Clock3,
  FileText,
  History,
  Menu,
  PanelLeft,
  Plus,
  Search,
  Trash2,
  X,
} from "lucide-react";

type Entry = { id: string; title: string; starred?: boolean; date: string; limit?: number };
const KEY = "papertrace.library.v1";
function snapshot() {
  try {
    return localStorage.getItem(KEY) || "[]";
  } catch {
    return "[]";
  }
}
function entries(value: string): Entry[] {
  try {
    const data = JSON.parse(value);
    return Array.isArray(data)
      ? data.filter((x) => x && typeof x.title === "string" && typeof x.id === "string")
      : [];
  } catch {
    return [];
  }
}
function subscribe(cb: () => void) {
  window.addEventListener("storage", cb);
  window.addEventListener(KEY, cb);
  return () => {
    window.removeEventListener("storage", cb);
    window.removeEventListener(KEY, cb);
  };
}
function write(data: Entry[]) {
  try {
    localStorage.setItem(KEY, JSON.stringify(data));
    window.dispatchEvent(new Event(KEY));
  } catch {
    window.alert("当前浏览器无法保存研究记录。");
  }
}
export function remember(id: string, title: string, limit?: number) {
  if (!title || id === "example") return;
  const all = entries(snapshot());
  const item = all.find((x) => x.id === id);
  if (item?.title === title && (!limit || limit === item.limit)) return;
  const next = { id, date: new Date().toISOString(), ...item, title, limit: limit || item?.limit };
  write([next, ...all.filter((x) => x.id !== id)]);
}
export function useLibrary() {
  return entries(useSyncExternalStore(subscribe, snapshot, () => "[]"));
}
function toggle(item: Entry) {
  write([{ ...item, starred: !item.starred }, ...entries(snapshot()).filter((x) => x.id !== item.id)]);
}

export function Dialog({
  label,
  onClose,
  children,
  wide = false,
  drawer = false,
}: {
  label: string;
  onClose: () => void;
  children: ReactNode;
  wide?: boolean;
  drawer?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = ref.current!;
    el.showModal();
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      el.close();
      document.body.style.overflow = prev;
    };
  }, []);
  return (
    <dialog
      ref={ref}
      aria-label={label}
      className={"pt-dialog" + (wide ? " pt-wide" : "") + (drawer ? " drawer" : "")}
      onCancel={onClose}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div>
        <header>
          <h2>{label}</h2>
          <button className="icon" onClick={onClose} aria-label="关闭">
            <X />
          </button>
        </header>
        {children}
      </div>
    </dialog>
  );
}

export default function Workspace({
  children,
  menu,
  actions,
  title = "研究工作台",
  current,
  onNew,
}: {
  children: ReactNode;
  menu?: ReactNode;
  actions?: ReactNode;
  title?: string;
  current?: string;
  onNew?: () => void;
}) {
  const [mobile, setMobile] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [modal, setModal] = useState<"guide" | "history" | "saved" | null>(null);
  const [text, setText] = useState("");
  const data = useLibrary();
  const item = data.find((x) => x.id === current);
  const show = useCallback((name: typeof modal) => {
    setText("");
    setMobile(false);
    setModal(name);
  }, []);
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setMobile(false);
      if (
        (e.ctrlKey || e.metaKey) &&
        e.key.toLowerCase() === "k" &&
        !document.querySelector("dialog[open]")
      ) {
        e.preventDefault();
        show("history");
      }
    }
    const desktop = window.matchMedia("(min-width:861px)");
    const reset = () => setMobile(false);
    desktop.addEventListener("change", reset);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      desktop.removeEventListener("change", reset);
    };
  }, [show]);
  const results = data.filter(
    (x) => (modal !== "saved" || x.starred) && x.title.toLowerCase().includes(text.trim().toLowerCase()),
  );
  const create = (
    <>
      <Plus />
      新建研究
    </>
  );
  return (
    <div className={"workspace" + (collapsed ? " is-small" : "") + (mobile ? " is-open" : "")}>
      {mobile && <button className="scrim" onClick={() => setMobile(false)} aria-label="收起菜单" />}
      <aside className="rail">
        <div className="rail-head">
          <Link href="/" className="logo">
            <Image src="/icon.svg" alt="" width={33} height={33} unoptimized />
            <span>PaperTrace</span>
          </Link>
          <button
            className="icon desk"
            aria-label="收起侧栏"
            title="收起侧栏"
            onClick={() => setCollapsed(true)}
          >
            <PanelLeft />
          </button>
          <button className="icon phone" aria-label="关闭菜单" onClick={() => setMobile(false)}>
            <X />
          </button>
        </div>
        <div
          className="rail-main"
          onClick={(e) => {
            if ((e.target as HTMLElement).closest("a,button")) setMobile(false);
          }}
        >
          {onNew ? (
            <button className="new-study" onClick={onNew}>
              {create}
            </button>
          ) : (
            <Link href="/" className="new-study">
              {create}
            </Link>
          )}
          {menu}
          {!menu && (
            <>
              <button className="nav-item" title="搜索研究 (Ctrl K)" onClick={() => show("history")}>
                <Search />
                搜索研究<kbd>Ctrl K</kbd>
              </button>
              <button className="nav-item" onClick={() => show("saved")}>
                <Bookmark />
                我的收藏
              </button>
              <div className="rail-rule" />
              <button className="rail-heading" onClick={() => show("history")}>
                最近研究
                <History size={15} />
              </button>
              {data.length ? (
                data.slice(0, 12).map((x) => (
                  <Link
                    className={"nav-item record" + (current === x.id ? " active" : "")}
                    href={"/result/" + encodeURIComponent(x.id)}
                    key={x.id}
                  >
                    <FileText />
                    <span>{x.title}</span>
                  </Link>
                ))
              ) : (
                <div className="empty-history">暂无研究记录</div>
              )}
            </>
          )}
        </div>
        <div className="rail-foot">
          {menu && (
            <button className="nav-item" onClick={() => show("history")}>
              <History />
              研究记录<kbd>Ctrl K</kbd>
            </button>
          )}
          <button className="nav-item" onClick={() => show("guide")}>
            <CircleHelp />
            使用指南
          </button>
          <div className="identity">记录仅保存在此浏览器</div>
        </div>
      </aside>
      <div className="workbody" inert={mobile}>
        <header className="workhead">
          <button
            className="icon phone"
            aria-label="打开菜单"
            title="打开菜单"
            onClick={() => setMobile(true)}
          >
            <Menu />
          </button>
          {collapsed && (
            <button
              className="icon desk"
              aria-label="展开侧栏"
              title="展开侧栏"
              onClick={() => setCollapsed(false)}
            >
              <PanelLeft />
            </button>
          )}
          <span className="work-title">{title}</span>
          <div className="head-actions">
            {item && (
              <button
                className="icon"
                title={item.starred ? "取消收藏" : "收藏研究"}
                onClick={() => toggle(item)}
              >
                <Bookmark fill={item.starred ? "currentColor" : "none"} />
              </button>
            )}
            {actions}
          </div>
        </header>
        {children}
      </div>
      {modal && (
        <Dialog
          label={modal === "guide" ? "使用指南" : modal === "history" ? "研究记录" : "我的收藏"}
          onClose={() => show(null)}
        >
          {modal === "guide" ? (
            <div className="guide">
              <h3>提出可以比较的问题</h3>
              <p>说明研究对象、干预或对照、想衡量的结果。中英文都可以，英文关键词通常更便于检索。</p>
              <h3>查阅报告和原文</h3>
              <p>点击综述中的引用编号，查看论文摘要和相关主张。勾选两条主张可并排对照研究条件与文本。</p>
              <h3>理解证据边界</h3>
              <p>PaperTrace 分析论文摘要。逐字命中只代表找到了原文，模型判定仍需人工检查。</p>
              <Link className="primary" href="/result/example" onClick={() => show(null)}>
                打开示例报告
                <ArrowUpRight />
              </Link>
            </div>
          ) : (
            <>
              <label className="history-input">
                <Search />
                <input
                  autoFocus
                  placeholder="按研究问题搜索"
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                />
              </label>
              <div className="history-items">
                {results.map((x) => (
                  <div key={x.id}>
                    <Link href={"/result/" + encodeURIComponent(x.id)} onClick={() => show(null)}>
                      {x.title}
                      <small>
                        <Clock3 size={12} />
                        {new Date(x.date).toLocaleDateString("zh-CN")}
                      </small>
                    </Link>
                    <button
                      className="icon"
                      title={x.starred ? "取消收藏" : "收藏研究"}
                      onClick={() => toggle(x)}
                    >
                      {x.starred ? <Check /> : <Bookmark />}
                    </button>
                    <button
                      className="icon"
                      title="移除本地记录"
                      onClick={() => {
                        if (confirm("从本地记录中移除？不会删除服务器上的任务。"))
                          write(data.filter((r) => r.id !== x.id));
                      }}
                    >
                      <Trash2 />
                    </button>
                  </div>
                ))}
                {!results.length && (
                  <p>
                    {text
                      ? "没有匹配的研究"
                      : modal === "saved"
                        ? "在报告右上角点击书签，即可收藏研究。"
                        : "还没有研究记录。新任务将在此浏览器中保留入口。"}
                  </p>
                )}
              </div>
            </>
          )}
        </Dialog>
      )}
    </div>
  );
}
