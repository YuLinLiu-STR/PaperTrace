import type { AnalysisResult, ExportFormat } from "@/lib/api";

export function exportExample(result: AnalysisResult, format: ExportFormat) {
  const content =
    format === "bib"
      ? result.papers
          .map(
            (p, i) =>
              `@misc{scifact${p.paper_id},\n  title = {${p.title}},\n  note = {SciFact, document ${p.paper_id}, reference ${i + 1}}\n}`,
          )
          .join("\n\n")
      : [
          "# " + result.query,
          "示例报告 · SciFact 语料 · 仅供演示，结论需核对原文",
          "## 综述",
          result.review,
          "## 论文与主张",
          ...result.papers.flatMap((p, i) => [
            `### [${i + 1}] ${p.title}`,
            ...result.claims
              .filter((c) => c.paper_id === p.id)
              .flatMap((c) => [
                "- " + c.conclusion,
                "> " + (result.verification?.quote_audit?.matches[c.id]?.text ?? "未定位到原文"),
              ]),
          ]),
          "## 研究建议",
          ...[...(result.recommendations?.questions ?? []), ...(result.recommendations?.methods ?? [])].map(
            (item) => "### " + item.title + "\n\n" + item.desc,
          ),
        ].join("\n\n");
  return {
    blob: new Blob([content], { type: "text/plain;charset=utf-8" }),
    filename: "PaperTrace-example." + format,
  };
}
