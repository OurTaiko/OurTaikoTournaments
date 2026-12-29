import type { Metadata } from "next";
export const metadata: Metadata = {
  title: "第二届世纪汇单店赛 · CenturyLink",
  description: "2026 年 12 月 27 日第二届世纪汇单店赛：最终排名、完整对阵、比赛成绩与比赛曲库。",
};
export default function TournamentLayout({ children }: { children: React.ReactNode }) {
  return children;
}
