import type { Metadata } from "next";
import "@fontsource-variable/inter/index.css";
import "@fontsource-variable/noto-sans-sc/index.css";
import "./globals.css";

export const metadata: Metadata = {
  title: "PaperTrace · 文献研究工作台",
  description: "检索学术论文，比较研究结论，回到摘要核对引文。",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="zh-CN">
      <body>{children}</body>
    </html>
  );
}
