/**
 * OpinionBar · 抽取标签分布（不表示支持率或研究共识）
 * ----------------------------------------
 * 把 N 条 claim 按 direction 聚合成三段横向堆叠条:
 *   positive (支持) → 翡翠
 *   neutral  (中立) → 灰蓝
 *   negative (反对) → 琥珀 (表示分歧/对立, 不用红色)
 *
 * 用法:
 *   <OpinionBar claims={result.claims} />
 */
"use client";

import type { Claim } from "@/lib/api";

interface Props {
  claims: Claim[];
  className?: string;
}

export default function OpinionBar({ claims, className = "" }: Props) {
  const total = claims.length;
  const pos = claims.filter((c) => c.direction === "positive").length;
  const neg = claims.filter((c) => c.direction === "negative").length;
  const neu = Math.max(0, total - pos - neg);

  const pct = (n: number) => total ? (n / total) * 100 : 0;

  return (
    <div className={className}>
      <div className="flex items-center justify-between text-12 text-text-secondary mb-2">
        <span className="eyebrow">主张抽取标签分布</span>
        <span className="num">共 {claims.length} 条主张</span>
      </div>

      {/* 6px 堆叠条 · 使用 border-radius 4px */}
      <div className="flex h-[6px] w-full overflow-hidden rounded-sm bg-bg-elevated">
        {pos > 0 && (
          <div
            title={`正向标签 · ${pos} 条`}
            style={{ width: `${pct(pos)}%` }}
            className="bg-brand"
          />
        )}
        {neu > 0 && (
          <div
            title={`中性 / 混合 / 描述性 · ${neu} 条`}
            style={{ width: `${pct(neu)}%` }}
            className="bg-accent-neutral"
          />
        )}
        {neg > 0 && (
          <div
            title={`负向标签 · ${neg} 条`}
            style={{ width: `${pct(neg)}%` }}
            className="bg-accent-negative"
          />
        )}
      </div>

      {/* 图例 · 数字+小方块, 无纯色胶囊 */}
      <div className="mt-3 flex flex-wrap gap-x-6 gap-y-2 text-12 text-text-secondary">
        <LegendDot color="bg-brand" label="正向标签" count={pos} total={total} />
        <LegendDot color="bg-accent-neutral" label="中性 / 混合 / 描述性" count={neu} total={total} />
        <LegendDot color="bg-accent-negative" label="负向标签" count={neg} total={total} />
      </div>
      <p className="mt-4 text-13 leading-relaxed text-text-secondary">
        {total === 0 ? "暂无可统计主张。" : "按主张条数统计，一篇论文可包含多条主张。"}
        正负标签沿用摘要抽取结果，可能涉及不同指标，不代表对研究问题的支持或反对，也不能作为领域共识率。
      </p>
    </div>
  );
}

function LegendDot({
  color,
  label,
  count,
  total,
}: {
  color: string;
  label: string;
  count: number;
  total: number;
}) {
  const pct = total ? Math.round((count / total) * 100) : 0;
  return (
    <span className="inline-flex items-center gap-2">
      <span className={`inline-block h-[8px] w-[8px] rounded-sm ${color}`} />
      <span className="text-text-secondary">{label}</span>
      <span className="num text-text-primary">{count}</span>
      <span className="num text-text-muted">· {pct}%</span>
    </span>
  );
}
