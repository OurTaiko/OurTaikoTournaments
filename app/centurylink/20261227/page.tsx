"use client";
// CenturyLink 2026 has finished; the page renders a frozen public snapshot.
// Regenerate with scripts/archive-tournament.mjs, never by hand.
import Link from "next/link";
import SiteFooter from "@/components/site-footer";
import { useEffect, useState } from "react";
import { CalendarDays, Drum, GitBranch, Info, ListOrdered, MapPin, Medal, Music2, Trophy, UsersRound } from "lucide-react";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import ClMatchSummary from "@/components/centurylink/cl-match-summary";
import { clSongName, clSongNumber, songWikiUrl } from "@/components/centurylink/cl-songs";
import { difficultyNames, type SongCatalog } from "@/lib/songs";
import {
  clBracket, clDefinition, clDesignatedKeys, clDesignatedLabels, clPlayer, clPoints, clSeed,
  clSpecialId, clStages, clStandings, clTotals,
  type CenturyLink, type ClMatch, type ClStage,
} from "@/lib/centurylink";
import * as s from "@/components/styles";
import { cn } from "@/lib/utils";
import archive from "@/data/archive/centurylink-20261227.json";

const tournament = archive.tournament as CenturyLink;
const catalog = archive.catalog as SongCatalog;
const pools: Record<ClStage, string[]> = archive.pools;
const standings = clStandings(tournament);
/** Public remarks on results whose songs were corrected after the event. */
const matchNote = (id: string) => archive.corrections.find(c => c.matchId === id)?.note;

const poolTitle = "text-[15px] mt-0 mb-3 flex gap-2 items-baseline";
const poolNote = "text-muted-foreground text-[12px] font-medium";
const songLink = "text-inherit hover:text-primary hover:underline hover:underline-offset-3 focus-visible:text-primary focus-visible:underline focus-visible:underline-offset-3";
/** Columns within each stage, following the organiser's bracket sheet. */
const stageColumns: Record<ClStage, { title: string; note: string; ids: string[] }[]> = {
  1: [
    { title: "首轮", note: "胜者进入 1-0 组", ids: ["G1", "G2", "G3", "G4"] },
    { title: "0-1 组", note: "败者获得第 7–8 名", ids: ["G5", "G6"] },
  ],
  2: [
    { title: "1-0 组", note: "胜者进入胜者组决赛", ids: ["G7", "G8"] },
    { title: "1-1 组", note: "败者获得第 5–6 名", ids: ["G9", "G10"] },
    { title: "殿军赛", note: "败者获得第 4 名", ids: ["G11"] },
  ],
  3: [
    { title: "胜者组决赛", note: "败者进入败者组决赛", ids: ["G12"] },
    { title: "败者组决赛", note: "败者获得季军", ids: ["G13"] },
    { title: "总决赛", note: "决出冠亚军", ids: ["G14"] },
  ],
};
const name = (id: string | null) => clPlayer(tournament, id)?.name ?? "—";
const matchScore = (m: ClMatch) => clDefinition(m.id).kind === "points" ? clPoints(m) : clTotals(m);

export default function CenturyLinkPage() {
  const [view, setView] = useState("bracket");
  const [stage, setStage] = useState<ClStage>(1);
  const [selected, setSelected] = useState<ClMatch | null>(null);
  useEffect(() => {
    const requested = new URLSearchParams(location.search).get("view");
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (requested && ["ranking", "songs", "rules"].includes(requested)) setView(requested);
  }, []);

  function matchCard(m: ClMatch) {
    const definition = clDefinition(m.id);
    const score = matchScore(m);
    return (
      <div className={s.matchSlot} key={m.id}>
        <button className={cn(s.matchCard, m.id === "G14" && "border-[#d7b24a] bg-[#fffdf6]")} onClick={() => setSelected(m)}
          aria-label={`${m.id} ${definition.title} ${name(m.a)} 对 ${name(m.b)}`}>
          <span className={s.matchMeta}>
            <span><b className="text-foreground font-semibold">{m.id}</b> · {definition.title}</span>
            <span className={s.matchStatus}>已结束{matchNote(m.id) && <b className="font-semibold text-primary">· 有备注</b>}</span>
          </span>
          {(["a", "b"] as const).map((side, i) => {
            const won = m.winner === m[side];
            return (
            <span key={side} className={s.player}>
              <span className={s.seed}>{clSeed(tournament, m[side])}</span>
              <span className={s.playerProfile}>
                <span className={cn(s.playerName, won ? s.winnerText : "text-muted-foreground")}>{name(m[side])}</span>
              </span>
              <span className={cn(s.score, won && s.winnerText)}>{score[i].toLocaleString()}</span>
            </span>
            );
          })}
        </button>
      </div>
    );
  }

  return (
    <>
      <header className={s.topbar}>
        <div className={s.topbarInner}>
          <Link className={s.brand} href="/"><span className={s.brandIcon}><Drum size={24} /></span>CenturyLink<span className={s.edition}>世纪汇店赛</span></Link>
          <span className={s.localTag}>第二届</span>
        </div>
      </header>
      <main className={s.container}>
        <section className={s.eventHead}>
          <div>
            <span className={s.eventKicker}>OURTAIKO COMMUNITY TOURNAMENT</span>
            <h1 className={s.eventTitle}>第二届世纪汇单店赛<span className={s.editionNo}>/ 02</span></h1>
            <div className={s.eventDetails}>
              <span className={s.eventDetail}><CalendarDays size={16} />2026.12.27 · 周日</span>
              <span className={s.eventDetail}><MapPin size={16} />酷玩空间世纪汇店</span>
            </div>
            <p className={cn(s.eventDetail, "mt-3 items-start text-[14px] text-muted-foreground mobile:text-[12px]")}><UsersRound aria-hidden="true" className="mt-1 size-4 shrink-0" /><span className="min-w-0 break-words">主办方：{archive.organizerNames.join("、")}</span></p>
          </div>
          <div className={s.eventFormat}>
            <span className={s.eventFormatItem}>8<span className={s.eventFormatLabel}>位选手</span></span>
            <span className={s.eventFormatItem}>3<span className={s.eventFormatLabel}>个阶段</span></span>
            <span className={s.eventFormatItem}>双败<span className={s.eventFormatLabel}>淘汰赛制</span></span>
          </div>
        </section>
        <div className={s.workspaceNav}>
          <Tabs value={view} onValueChange={setView} className={s.workspaceTabs}>
            <TabsList className={s.mainTabs} variant="line">
              <TabsTrigger className={s.mainTab} value="bracket"><GitBranch />赛程对阵</TabsTrigger>
              <TabsTrigger className={s.mainTab} value="ranking"><ListOrdered />排位赛</TabsTrigger>
              <TabsTrigger className={s.mainTab} value="songs"><Music2 />比赛曲库</TabsTrigger>
              <TabsTrigger className={s.mainTab} value="rules"><CalendarDays />赛事指南</TabsTrigger>
            </TabsList>
          </Tabs>
          <span className={s.syncLabel}>赛事已结束 · 最终赛果</span>
        </div>
        {view === "bracket" && <>
          <section className="mt-7" aria-label="最终排名">
            <div className={s.sectionHeading}><h2 className={s.sectionTitle}><Medal size={19} />最终排名</h2></div>
            <ol className="list-none p-0 m-0 grid grid-cols-4 gap-2.5 mobile:grid-cols-2">{standings.map((row, i) => (
              <li key={i} className="flex items-center gap-2.5 bg-card border border-line rounded-[12px] py-3 px-3.5 text-[14px] min-w-0">
                <span className="text-[11px] text-muted-foreground whitespace-nowrap">{row.place}</span>
                <b className="overflow-hidden text-ellipsis whitespace-nowrap text-foreground font-semibold">{name(row.playerId)}</b>
                {i === 0 && <Trophy size={16} className="text-[#c79a1c] ml-auto shrink-0" />}
              </li>
            ))}</ol>
          </section>
          <section className={s.bracketSection}>
            <div className={s.sectionHeading}>
              <h2 className={s.sectionTitle}>晋级之路</h2>
              <span className={s.sectionNote}>共 {clBracket.length} 场 · 点击比赛查看详情</span>
            </div>
            <Tabs value={String(stage)} onValueChange={v => setStage(Number(v) as ClStage)} className={s.mobileRounds}>
              <TabsList className={s.mobileRoundsList}>{clStages.map(st => <TabsTrigger key={st.round} value={String(st.round)} className={s.mobileRoundsTab}>{st.name}</TabsTrigger>)}</TabsList>
            </Tabs>
            <div className="flex flex-col gap-[22px]">
              {clStages.map(st => (
                <section key={st.round} className={cn("bg-card border border-line rounded-[18px] pt-5 px-[22px] pb-[22px] mobile:hidden mobile:p-4 mobile:rounded-[16px]", stage === st.round && "mobile:block")} aria-label={st.name}>
                  <header className="flex items-baseline justify-between gap-3 mb-4 flex-wrap">
                    <h3 className="m-0 text-[17px] flex items-baseline gap-2">{st.name}<small className="text-muted-foreground text-[12px] font-medium">{st.en}</small></h3>
                    <span className="text-muted-foreground text-[12px]">{st.summary} · 曲库 {st.pool}</span>
                  </header>
                  <div className={cn("grid gap-[18px] [align-items:start] mobile:grid-cols-[1fr]", stageColumns[st.round].length === 2 ? "grid-cols-[2fr_1fr]" : "grid-cols-3")}>
                    {stageColumns[st.round].map((column, index) => (
                      <div key={column.title}>
                        <div className={cn(s.roundTitle, "flex-col items-start gap-0.5")}><span className="font-semibold text-foreground">{column.title}</span><small className={s.roundTitleNote}>{column.note}</small></div>
                        <div className={stageColumns[st.round].length === 2 && index === 0 ? "grid flex-col grid-cols-2 gap-3 mobile:grid-cols-[1fr]" : "flex flex-col gap-3"}>
                          {column.ids.map(id => matchCard(tournament.matches.find(m => m.id === id)!))}
                        </div>
                      </div>
                    ))}
                  </div>
                </section>
              ))}
            </div>
            <div className={s.bracketLegend}>
              <span className={s.legendItem}><i className={cn(s.dot, "bg-[#a4a4af]")} />已结束</span>
              <span className={s.legendNote}>双败淘汰 · 累计落败 2 次淘汰 · 第三阶段为抢 3 分制</span>
            </div>
          </section>
        </>}

        {view === "ranking" && (
          <section>
            <div className={s.sectionHeading}>
              <h2 className={s.sectionTitle}>排位赛</h2>
              <span className={s.sectionNote}>排位已确认</span>
            </div>
            <p className={s.songNote}>8 位正赛选手单独游玩一首指定曲，按得分从高到低确定了正赛顺位。</p>
            <div className={cn(s.designated, "m-0 mb-[18px]")}>
              <Music2 size={22} />
              <div>
                <h3 className={s.designatedTitle}>排位赛指定曲</h3>
                <p className={s.designatedText}>{clSongName(clSpecialId("ranking"), catalog)}</p>
              </div>
            </div>
            <div className="flex flex-col gap-2">
              {tournament.ranking.seeds.map(id => clPlayer(tournament, id)!).map((p, i) => (
                <div className={s.songRow} key={p.id}>
                  <span className={s.songIndex}>#{i + 1}</span>
                  <span className={s.songTitle}>{p.name}</span>
                  <span className={s.stars}>{p.rankingScore?.toLocaleString()}</span>
                </div>
              ))}
            </div>
          </section>
        )}

        {view === "songs" && (
          <section>
            <div className={s.sectionHeading}><h2 className={s.sectionTitle}>比赛曲库</h2><span className={s.sectionNote}>共 32 首 · 各阶段曲库有重叠</span></div>
            <p className={s.songNote}>曲名与星级来自 OurTaiko，为赛事结束后的存档。</p>
            {clStages.map(st => (
              <div key={st.round} className="mt-[26px]">
                <h3 className={poolTitle}>{st.name}<small className={poolNote}>{st.pool}</small></h3>
                <div className={s.songList}>
                  {pools[st.round].map(id => {
                    const song = catalog[id];
                    return (
                      <div className={s.songRow} key={id}>
                        <span className={s.songIndex}>{String(clSongNumber(id)).padStart(2, "0")}</span>
                        <Music2 size={20} className={s.songIcon} />
                        <span className={s.songTitle}><a className={songLink} href={songWikiUrl(song.songID)} target="_blank" rel="noreferrer">{song.title}</a>{song.difficultyIndex !== 4 && <small className={s.songTag}>{difficultyNames[song.difficultyIndex]}</small>}</span>
                        <span className={s.stars}>★ {song.stars ?? "—"}</span>
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
            <div className="mt-[26px]">
              <h3 className={poolTitle}>指定曲与决胜曲</h3>
              <div className={s.songList}>
                {clDesignatedKeys.map(key => {
                  const id = clSpecialId(key);
                  return (
                    <div className={s.songRow} key={key}>
                      <span className={s.songIndex}><Trophy size={15} /></span>
                      <span className={s.songTitle}>{clDesignatedLabels[key]}<small className={s.songTag}><a className={songLink} href={songWikiUrl(catalog[id].songID)} target="_blank" rel="noreferrer">{clSongName(id, catalog)}</a></small></span>
                      <span className={s.stars}>★ {catalog[id].stars ?? "—"}</span>
                    </div>
                  );
                })}
              </div>
            </div>
          </section>
        )}

        {view === "rules" && (
          <section className={s.rules}>
            <h2 className={s.rulesTitle}>赛事规则回顾</h2>
            <p className={s.rulesLede}>2026 年 12 月 27 日于酷玩空间世纪汇店进行。正赛采用双败淘汰制，累计落败 2 次的选手淘汰。全程乐曲选项只能更改「调整音符位置」与「语音」。</p>
            <div className={s.ruleGrid}>
              <article className={s.ruleCard}>
                <span className={s.ruleNo}>00</span>
                <h3 className={s.ruleTitle}>排位赛</h3>
                <p className={s.ruleText}>进入正赛的 8 位选手单独游玩一首指定曲，按得分排定 1–8 号顺位；首轮 1v8、2v7、3v6、4v5。</p>
              </article>
              <article className={s.ruleCard}>
                <span className={s.ruleNo}>01</span>
                <h3 className={s.ruleTitle}>第一阶段 · 8 进 6</h3>
                <p className={s.ruleText}>曲库为曲 1–10。首轮与 0-1 组均由高顺位先禁用 1 首、低顺位后禁用 1 首，再依次各选 1 首，比较两首总分。首轮败者进入 0-1 组，0-1 组负者获得第 7、8 名。</p>
              </article>
              <article className={s.ruleCard}>
                <span className={s.ruleNo}>02</span>
                <h3 className={s.ruleTitle}>第二阶段 · 6 进 3</h3>
                <p className={s.ruleText}>曲库为曲 5–18。双方各禁用 1 首、各选 1 首，再演奏 1 首指定曲，比较三首总分。1-0 组胜者进入胜者组决赛；1-1 组负者获得第 5、6 名，胜者之间再赛一场，负者获得第 4 名。</p>
              </article>
              <article className={s.ruleCard}>
                <span className={s.ruleNo}>03</span>
                <h3 className={s.ruleTitle}>决赛阶段 · 抢 3 分</h3>
                <p className={s.ruleText}>曲库为曲 19–32。双方轮流各禁用 1 首，总决赛中胜者组冠军可再禁用 1 首。主办方每次随机抽取 1 首，可连续逐首抽完后再比赛，最多抽 4 首。每首得分高者得 1 分，先得 3 分者获胜；2:2 时演奏决胜曲。</p>
              </article>
              <article className={s.ruleCard}>
                <span className={s.ruleNo}>04</span>
                <h3 className={s.ruleTitle}>换边与演奏顺序</h3>
                <p className={s.ruleText}>每场通过猜硬币决定选边与演奏顺序，每首结束后双方换边。同一阶段内，一名选手不能多次游玩同一首曲目（指定曲除外）。</p>
              </article>
              <article className={s.ruleCard}>
                <span className={s.ruleNo}>05</span>
                <h3 className={s.ruleTitle}>同分加赛</h3>
                <p className={s.ruleText}>同分影响晋级或总比分持平时，从对应曲库额外抽取一首加赛，直至分出胜负。禁用只在本场有效。</p>
              </article>
            </div>
          </section>
        )}

        <SiteFooter note="赛果存档 · 曲名与星级来自 OurTaiko" />
      </main>
      <Sheet open={!!selected} onOpenChange={v => !v && setSelected(null)}>
        <SheetContent className={s.matchSheet}>
          <SheetHeader className={s.sheetHeader}>
            <SheetTitle className={s.sheetTitle}>比赛详情</SheetTitle>
            <SheetDescription className={s.sheetDescription}>{selected && `${clStages[selected.round - 1].name} · ${selected.id} · ${clDefinition(selected.id).title}`}</SheetDescription>
          </SheetHeader>
          {selected && (
            <div className={s.sheetBody}>
              <div className={s.contestants}>
                {(["a", "b"] as const).map(side => (
                  <div key={side} className={side === "b" ? "col-start-3" : undefined}>
                    <h2 className={s.contestantName}>{name(selected[side])}</h2>
                    <span className={s.playerRating}>排位 #{clSeed(tournament, selected[side])}</span>
                  </div>
                ))}
                <span className={s.contestantsVs}>VS</span>
              </div>
              <p className={s.ratingSource}>{clDefinition(selected.id).eliminates ? `本场败者获得${clDefinition(selected.id).eliminates}` : selected.id === "G12" ? "本场败者进入败者组决赛" : "本场败者进入败者组"}</p>
              {matchNote(selected.id) && <p role="note" className="mb-6 flex items-start gap-2 rounded-[10px] border border-line bg-soft-yellow p-3.5 text-[13px] leading-[1.8]">
                <Info size={16} aria-hidden="true" className="mt-1 shrink-0 text-primary" /><span className="min-w-0"><b>备注：</b>{matchNote(selected.id)}</span>
              </p>}
              <ClMatchSummary tournament={tournament} match={selected} catalog={catalog} />
            </div>
          )}
        </SheetContent>
      </Sheet>
    </>
  );
}
